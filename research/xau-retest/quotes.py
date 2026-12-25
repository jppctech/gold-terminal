"""Paper execution for all qualifying XAUUSD signals on original MT5 bid/ask paths.
No trading endpoints. Dates are MT5 bar labels. Monetary units are cents internally.
"""
from dataclasses import replace
from functools import lru_cache
from evaluate import *
from history import quote_file,frame,DTYPE
from simulation import plan,Costs

@lru_cache(maxsize=10)
def quotes(day):
    return np.load(quote_file(day),mmap_mode='r',allow_pickle=False)
def read_status():
    return json.loads((CACHE/'quote_status.json').read_text())
def ensure_coverage():
    log=read_status()
    dates=frame('D1')['time']
    for date in dates[dates>=QUOTED]:
        info=log[ymd(date)]
        f=quote_file(date)
        if checksum(f)!=info['sha256'] or not info['count']:raise ValueError('Quote data missing or changed '+ymd(date))
    return log
def get_path(day,second,latency,hold,loader=quotes,limit_ms=10000):
    start=(second-day)*1000
    end=start+hold*60000
    a=loader(int(day))
    if a is None:return None,'No data'
    left,right=np.searchsorted(a['ms'],[start+latency,end])
    if left>=len(a) or a['ms'][left]-start>limit_ms:return None,'Delayed'
    raw=a[left:min(len(a),right+1)]
    if right>=len(a):
        # Never value an unobserved expiry at the previous close. The market can gap.
        for more in range(1,9):
            try:nxt=loader(int(day+more*DAY))
            except FileNotFoundError:continue
            if nxt is None or not len(nxt):continue
            extra=nxt[:1].copy()
            extra['ms']+=int(more*DAY*1000)
            raw=np.concatenate((raw,extra))
            break
    return raw,'OK'
def prices(q,fill,d,sl,tp,costs,expire_ms):
    if not len(q):raise ValueError('Empty path')
    marked=(q['bid']-fill if d==1 else fill-q['ask']-costs.widen).astype('i4')
    hit=(marked<=-sl)|(marked>=tp)|(q['ms']>=expire_ms)
    done=bool(hit.any())
    last=int(np.argmax(hit)) if done else len(q)-1
    result=('Open' if not done else 'Stop' if marked[last]<=-sl else 'Target' if marked[last]>=tp else 'Time')
    move=min(tp,int(marked[last]))-costs.slip
    pnl=(marked[:last+1]-costs.slip)*5-costs.fee
    pnl[-1]=move*5-costs.fee
    return last,result,move,pnl
def archive_gaps(tab):
    # Sparse M1 cannot reveal intraminute ordering. Measure actual quote silence as well.
    bad={ymd_:np.array(v['bad'],dtype='i8') for ymd_,v in tab.items()}
    def between(start,stop):
        days=range(start//DAY*DAY,stop//DAY*DAY+1,DAY)
        return sum(int(((bad[ymd(day)]>=start//60*60)&(bad[ymd(day)]<=stop)).sum()) for day in days if ymd(day) in bad)
    return between
def tick_orders(s,br,costs=NORMAL,*,loader=quotes,log=None,return_marks=False,limit_ms=10000):
    if log is None:log=read_status()
    bad=archive_gaps(log)
    raw=s.reset_index(drop=True).copy()
    records=[];marks={}
    for i,b in enumerate(raw.itertuples(index=False)):
        at=int(b.when);day=at//DAY*DAY
        q,status=get_path(day,at,costs.latency,br.max_hold,loader,limit_ms)
        rec=dict(eligible=False,quality=status,order=i)
        records.append(rec)
        if q is None or not len(q):continue
        delay=int(q['ms'][0])-(at-day)*1000
        entry_ms=at*1000+delay
        base=int(q['ask'][0])-int(q['bid'][0])
        spread=base+costs.widen
        rec.update(quote_spread=spread,delay_ms=delay,entry_ms=entry_ms)
        if base<0 or base>50:
            rec['quality']='Spread';continue
        d=int(b.d)
        fill=int(q['bid'][0])+(spread if d==1 else 0)+costs.slip*d
        sl,tp,risk,profit,ok=plan(raw.iloc[i:i+1],np.array([fill],dtype='i4'),np.array([spread],dtype='i4'),br,costs)
        if not ok[0]:
            rec['quality']='Clearance or R';continue
        sl,tp,risk,profit=map(lambda x:int(x[0]),[sl,tp,risk,profit])
        idx,status,move,pl=prices(q,fill,d,sl,tp,costs,(at-day+60*br.max_hold)*1000)
        path=q[:idx+1]
        if np.any((path['bid']<=0)|(path['ask']<path['bid'])):raise ValueError('Invalid quote in trade '+fmt(at))
        end_ms=day*1000+int(path['ms'][-1])
        # Rounding up avoids crediting an extra second to cooldown.
        out=(end_ms+999)//1000
        maxidle=max(delay,int(np.diff(path['ms']).max(initial=0)))
        broken=bad(at,end_ms//1000)
        crossed=bool((np.diff(path['ms']//60000)>1).any())
        rec.update(eligible=True,quality='Unverified M1' if broken else 'Gap' if crossed else 'OK',
             fill=fill,sl=sl,tp=tp,SL=fill-d*sl,TP=fill+d*tp,risk=risk,planned=profit,
             out=out,exit_ms=end_ms,exit_price=fill+d*move,result=status,net=int(pl[-1]),adverse=int(pl.min()),
             favorable=int(pl.max()),ambiguous=False,closed=(status!='Open'),gap=crossed,overnight=end_ms//1000//DAY!=day//DAY,
             bad_minutes=broken,max_idle_ms=maxidle,ticks=len(path),max_spread=int((path['ask']-path['bid']).max())+costs.widen)
        if return_marks:marks[i]=pl
    if not records:return raw,marks
    info=pd.DataFrame(records)
    z=pd.concat([raw,info],axis=1)
    return z,marks

def tick_schedule(a,capital=10000,limit=2,cooldown=30,include_open=False):
    if not len(a):return a.copy()
    z=a.loc[a.eligible].sort_values(['when','known'],ascending=[True,False],kind='stable')
    if not len(z):return z.reset_index(drop=True)
    for col in ['net','risk','planned','sl','tp','out','entry_ms','exit_ms','fill','exit_price','SL','TP','adverse','favorable','bad_minutes','ticks','max_idle_ms','max_spread','quote_spread','delay_ms']:
        z[col]=z[col].astype('i8')
    for col in ['ambiguous','closed','gap','overnight']:z[col]=z[col].astype('bool')
    z=z[z.groupby('when').d.transform('nunique')==1].drop_duplicates('when',keep='first')
    cap=int(round(capital*100))
    balance=opening=cap;day=-1;count=0;blocked=0;take=[]
    for v in z.itertuples():
        if v.entry_ms<blocked:continue
        if v.when//DAY!=day:day=v.when//DAY;opening=balance;count=0
        if count>=limit or opening-balance+v.risk+250>=min(cap,opening)*4//100:continue
        if not v.closed:
            if include_open:take.append(v.Index)
            break
        take.append(v.Index)
        balance+=v.net;count+=1
        blocked=v.exit_ms+cooldown*60000
    return z.loc[take].reset_index(drop=True)

def mark_risk(t,marks,capital=10000):
    cap=int(round(capital*100));balance=peak=opening=cap;day=-1
    dd=daily=0.;dollars=day_loss=0;breaches=set()
    for v in t.itertuples():
        if v.when//DAY!=day:
            day=v.when//DAY;opening=balance
        line=balance+marks[v.order].astype('i8')
        assert line[-1]==balance+v.net and line.min()==balance+v.adverse
        peaks=np.maximum.accumulate(np.maximum(line,peak))
        dd=max(dd,float(np.max((peaks-line)/peaks)))
        dollars=max(dollars,int((peaks-line).max()))
        draw=(opening-int(line.min()))/min(cap,opening)
        daily=max(daily,draw)
        day_loss=max(day_loss,opening-int(line.min()))
        if draw>=.04:breaches.add(day)
        peak=int(peaks[-1]);balance=int(line[-1])
    return dict(tick_dd=round(100*dd,5),tick_daily=round(100*daily,5),peak_usd=round(dollars/100,2),
        daily_usd=round(day_loss/100,2),tick_breaches=len(breaches),end=round(balance/100,2))

def write_ticks(t,file,capital=10000):
    if not len(t):
        pd.DataFrame(columns=['when','result','net']).to_csv(file,index=False)
        return
    df=export(t,file,capital)
    for k in ['entry_ms','exit_ms']:df[k.replace('_ms','_time')]=pd.to_datetime(t[k],unit='ms')
    for k in ['quality','delay_ms','bad_minutes','max_idle_ms','ticks']:df[k]=t[k]
    df['max_spread']=t.max_spread/100
    df['minutes']=(t.exit_ms-t.entry_ms)/60000
    df.to_csv(file,index=False,float_format='%.4f')
def paired(t,key,cost):
    bars=split(read_book(key,'bars',cost),QUOTED,SNAP)
    cols=['when','d','known','net','result','fill','quote_spread','risk','out']
    df=bars[cols].merge(t[cols],how='outer',on=['when','d','known'],indicator='origin',suffixes=('_bar','_tick'),validate='1:1')
    for k in ['when','known','out_bar','out_tick']:df[k]=pd.to_datetime(df[k],unit='s')
    for k in ['net','fill','quote_spread','risk']:
        for suffix in ('_bar','_tick'):df[k+suffix]=df[k+suffix]/100
    df.to_csv(OUT/f'paired_{key}_{cost}.csv',index=False,float_format='%.4f')
    same=df[df.origin=='both']
    return dict(paired=len(same),paired_candles=round(float(same.net_bar.sum()),2),
        paired_quotes=round(float(same.net_tick.sum()),2),bar_only=len(bars)-len(same),tick_only=len(t)-len(same),
        result_changes=int((same.result_tick!=same.result_bar).sum()))
def run():
    log=ensure_coverage()
    rows=[];caps=[];sens=[];extra=[]
    # Include the partial first month as a separate sensitivity. Never use a missing opening interval.
    may=sec('2025-05-27T10:37')
    for key,(_,br,_) in methods().items():
        s=pd.read_parquet(data_name(key))
        opportunity=split(s,QUOTED,SNAP)
        for cost,settings in COSTS.items():
            a,marks=tick_orders(opportunity,br,settings,log=log,return_marks=True)
            if (a.quality=='No data').any():raise ValueError('Missing tick quote')
            a.to_parquet(CACHE/f'tick_opportunities_{key}_{cost}.parquet',index=False)
            t=tick_schedule(a)
            if len(t) and not t.closed.all():raise ValueError('Unclosed historic trade')
            t.to_parquet(cache_name(key,'ticks',cost),index=False)
            write_ticks(t,OUT/f'ticks_{key}_{cost}.csv')
            counts=a.quality.value_counts()
            row=dict(model=key,source='ticks',cost=cost,period='quotes',raw=len(a),allowed=int(a.eligible.sum()),
                wide=int(counts.get('Spread',0)),delayed=int(counts.get('Delayed',0)),bracket=int(counts.get('Clearance or R',0)),
                disputed=int((t.bad_minutes>0).sum()),max_silence=float(t.max_idle_ms.max()/1000),ticks=int(t.ticks.sum()),
                median_spread=float(t.quote_spread.median()/100),mean_delay=round(float(t.delay_ms.mean()),3),
                **record(t,QUOTED,SNAP),**mark_risk(t,marks),**paired(t,key,cost))
            if row['daily']!=row['tick_daily'] or row['breach']!=row['tick_breaches']:raise AssertionError('Daily path')
            rows.append(row)
            print({k:row[k] for k in ['model','cost','n','net','win','pf','tick_dd','tick_daily','wide','delayed','gaps','disputed','max_silence']},flush=True)
            for c in [1000,2500,5000,10000,25000,50000,100000]:
                rest=tick_schedule(a,capital=c)
                caps.append(dict(model=key,cost=cost,capital=c,**basic_metrics(rest,c),**mark_risk(rest,marks,c)))
            clean=t.loc[(t.bad_minutes==0)&~t.gap]
            extra.append(dict(model=key,cost=cost,period='Excluding broken paths',**basic_metrics(clean)))
            pessimistic=t.copy()
            bad=(t.bad_minutes>0)|t.gap
            pessimistic.loc[bad,'net']=np.minimum(t.net[bad],-t.risk[bad])
            extra.append(dict(model=key,cost=cost,period='Charge disrupted paths as losses',n=len(t),net=round(float(pessimistic.net.sum()/100),2)))
        early=split(s,may,QUOTED)
        raw,_=tick_orders(early,br,NORMAL,log=log)
        extra.append(dict(model=key,cost='normal',period='Earlier available quotes (May 27–31)',**basic_metrics(tick_schedule(raw))))
        for ms in [0,250,750,1000,2500,5000]:
            fill=replace(NORMAL,latency=ms)
            orders,marks=tick_orders(opportunity,br,fill,log=log,return_marks=True)
            t=tick_schedule(orders)
            sens.append(dict(model=key,latency_ms=ms,**basic_metrics(t),**mark_risk(t,marks)))
    save_table(rows,'quote_performance.csv')
    pd.DataFrame(caps).to_csv(OUT/'quote_sizes.csv',index=False)
    pd.DataFrame(sens).to_csv(OUT/'delays.csv',index=False)
    pd.DataFrame(extra).to_csv(OUT/'quote_gaps.csv',index=False)
if __name__=='__main__':run()

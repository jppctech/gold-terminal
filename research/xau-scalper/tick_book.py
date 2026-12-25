"""Independent chronological simulation over the contiguous archived quote period."""
from ticks import *
from holdout import locked
def run():
    rule=locked()
    sl,tp=rule['sl'],rule['tp']
    start=int(pd.Timestamp('2025-06-01').timestamp())
    allsignals=pd.read_csv(CACHE/'opportunities.csv')
    scheduled=allsignals[allsignals.entry>=start]
    raw=load('M1')
    opportunities=[]
    for row0 in scheduled.itertuples():
        t,j,d=row0.entry,row0.idx,row0.direction
        file=CACHE/'ticks'/f'{t}.npz'
        if not file.exists():raise ValueError('Uncovered quote window '+str(t))
        with np.load(file) as ticks:
            window={k:ticks[k] for k in ticks.files}
        assert raw[j]['time']==t
        q=replay(SimpleNamespace(entry=t,side=d,net=0),raw[j:j+121],window,sl,tp)
        if q['status']!='Matched':raise ValueError((t,q['status']))
        opportunities.append((t,d,q,window))
    summary={}
    for flag,key in [(False,'same_rules'),(True,'cap_at_open')]:
        equity=peak=1000000
        dd=daily=0
        recs=[]
        block=0;previous=0;barred=0
        for t,d,q,window in opportunities:
            if previous!=t//86400:
                previous=t//86400;count=0;opening=equity
            if t*1000<block or count>=2 or opening-equity+sl*5+250>=min(1000000,opening)*.04:continue
            if flag and q['spread']>.50:
                barred+=1;continue
            last=q['quotes']-1
            when=t*1000+int(window['ms'][last])
            mark=window['bid' if d>0 else 'ask'][:last+1].astype('int64')
            line=equity+((mark-round(q['tick_fill']*100))*d-5)*5-35
            line[-1]=equity+round(q['tick_net']*100)
            peaks=np.maximum.accumulate(np.maximum(line,peak))
            dd=max(dd,float(np.max((peaks-line)/peaks)))
            daily=max(daily,(opening-int(line.min()))/min(1000000,opening))
            peak=int(peaks[-1]);equity=int(line[-1])
            block=when+1800000
            count+=1
            recs.append(dict(signal=pd.to_datetime(t,unit='s'),side='Long' if d==1 else 'Short',
                entry=pd.to_datetime(t*1000+int(window['ms'][0]),unit='ms'),exit=pd.to_datetime(when,unit='ms'),
                lots=.05,spread=q['spread'],fill=q['tick_fill'],exit_price=q['tick_exit'],result=q['exit_type'],
                minutes=round(q['seconds']/60,2),net=q['tick_net'],balance=equity/100,adverse=q['adverse'],quotes=q['quotes']))
        df=pd.DataFrame(recs)
        df.to_csv(OUT/(key+'.csv'),index=False)
        n=df.net
        summary[key]=dict(opportunities=len(opportunities),skipped=barred,n=len(df),dd=round(100*dd,3),
            daily=round(100*daily,3),net=round(float(n.sum()),2),win=round(float((n>0).mean()*100),2),
            pf=round(float(n[n>0].sum()/-n[n<0].sum()),3),hit=round(float((df.result=='TP').mean()*100),2),
            ticks=int(df.quotes.sum()),first=str(df.entry.min()),last=str(df.exit.max()))
        assert round(n.sum()*100)==equity-1000000
    print(summary)
    (OUT/'tick_book.json').write_text(json.dumps(summary,indent=2))
if __name__=='__main__':run()

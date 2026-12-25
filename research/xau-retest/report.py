"""Generate a local, offline XAUUSD paper laboratory. Use only captured, verified data."""
from evaluate import *
from quotes import quotes
from history import frame
from market import TIME
import itertools
import base64
HTML=ROOT/'XAUUSD-Retest.html'
def records(file,columns=None):
    t=pd.read_csv(OUT/file)
    if columns:t=t[columns.split()]
    return json.loads(t.to_json(orient='records',double_precision=6))
def tiny(a,i,j):
    return np.column_stack([a.t[i:j],a.o[i:j],a.h[i:j],a.l[i:j],a.c[i:j]]).tolist()
def summary_curve(t):
    # Closed P/L in cents at each exit. Every path starts at zero.
    return np.column_stack([t.out.to_numpy(dtype='i8'),t.net.to_numpy(dtype='i8').cumsum()]).tolist()
def compact(k,side,cost,t,m):
    b=m.M1
    j=int(t.j);stamp=int(t.when);day=stamp//DAY*DAY
    end=(int(t.exit_ms)//60000)*60
    exit_ix=int(b.t.searchsorted(end))
    if exit_ix>=len(b) or b.t[exit_ix]!=end:raise ValueError('Missing exit bar')
    info={'k':k,'cost':cost}
    fields='source d when formed known touch signal edge far wick fill SL TP risk planned quote_spread net adverse favorable result exit_price entry_ms exit_ms ticks max_idle_ms max_spread gap signal_bid'.split()
    for field in fields:
        value=getattr(t,field)
        info[field]=value.item() if hasattr(value,'item') else value
    special={'A':[],'B':['level','broken','reclaimed','sweep_extreme'],'C':['poc','val','vah','step']}[k]
    for field in special:info[field]=int(getattr(t,field))
    info['atr']=round(float(t.H1_atr/100),3)
    info['m1']=round(float(t.m1atr/100),3)
    info['bias']=round(float(t.H4_bias*t.d/100),3)
    info['slope']=round(float(t.H4_slope*t.d/100),3)
    info['key']=k+cost+str(stamp)
    # Limit the small origin chart to data available when the zone became actionable.
    origin='M1' if k=='B' else 'M5' if t.source=='Europe' or k=='C' else 'H1'
    tf=getattr(m,origin);right=int(tf.ix(t.known))+1
    sample=int(tf.t.searchsorted(t.formed))
    start=max(0,min(sample-7,right-44))
    info['origin']=tiny(tf,start,right)
    info['tf']=origin
    assert info['origin'][-1][0]+TIME[origin]<=t.known
    first=int(b.t.searchsorted(t.touch))-44
    candles=tiny(b,first,exit_ix+1)
    q=quotes(day)
    times=q['ms']
    def so_far(start,ts,expected=None):
        l=int(times.searchsorted((start-day)*1000))
        r=int(times.searchsorted(ts-day*1000,side='right')) if expected is None else expected
        if not l<r:raise ValueError('No quotes for partial candle')
        # Include the current bid on an ask-only update. The last candle cannot
        # reveal any bid that occurred later than the modeled observation.
        bid=q['bid'][l:r]
        return [start,int(bid[0]),int(bid.max()),int(bid.min()),int(bid[-1])]
    latency=COSTS[cost].latency
    idx=int(times.searchsorted((stamp-day)*1000+latency))
    assert int(times[idx])+day*1000==t.entry_ms
    last=idx+int(t.ticks)
    assert int(times[last-1])+day*1000==t.exit_ms
    info['at_entry']=so_far(stamp,t.entry_ms,idx+1)
    candles[-1]=so_far(end,t.exit_ms,last)
    info['bars']=candles
    info['touch_ix']=44
    info['entry_ix']=j-first
    assert info['bars'][44][0]==t.touch and info['bars'][j-first][0]==stamp
    assert info['bars'][j-first-1][4]==t.signal_bid
    if k=='A':
        info['level']=int(max(b.h[j-4:j]) if t.d==1 else min(b.l[j-4:j]))
    if k=='B':info['block_time']=int(b.t[int(t.origin)])
    return info
def payload():
    verify()
    m=Market(start=sec('2024-01-01'))
    # Stored indices are for the full archive. Convert back to timestamps when using a subset.
    bundle=dict(tickets={},paths={},performance=records('performance.csv'),quotes=records('quote_performance.csv'),
        remote=records('alternate_performance.csv'),cross=json.loads((OUT/'alternate_info.json').read_text()),
        sizes=records('quote_sizes.csv'),challenges=records('illustrative_windows.csv'),delays=records('delays.csv'),
        changes=records('diagnostic_changes.csv','model cost setting delta n net win pf hit'),
        monthly=records('months.csv','model source cost month net n wins targets'),
        initial=records('validation.csv','candidate dev_n dev_win dev_net val_n val_win val_net val_high_net'),
        audit=json.loads((OUT/'scalar_verification.json').read_text()),history=json.loads((CACHE/'data.json').read_text()),
        coverage=json.loads((OUT/'coverage.json').read_text()))
    for key,cost in itertools.product(NAMES,COSTS):
        t=read_book(key,'ticks',cost).copy()
        t['j']=m.M1.t.searchsorted(t.when)
        if key=='B':
            full=frame('M1')['time']
            t['origin']=m.M1.t.searchsorted(full[t.origin.to_numpy(dtype='i8')])
        bundle['tickets'][key+cost]=[compact(key,int(v.d),cost,v,m) for v in t.itertuples()]
        paths={'quotes':summary_curve(t)}
        for window in ['dev','validation','final','quote_window']:
            ledger=split(read_book(key,'bars',cost),*STAGES[window])
            paths[window]=summary_curve(ledger)
        ledger=split(read_book(key,'alternate',cost),RECENT,sec('2026-08-01'))
        paths['external']=summary_curve(ledger)
        bundle['paths'][key+cost]=paths
    for name in ['forward','explanation','snapshot','forecast_note']:
        path=OUT/(name+'.json')
        if path.exists():bundle[name]=json.loads(path.read_text(encoding='utf8'))
    return bundle
def build(data=None,filename=HTML):
    if data is None:data=payload()
    asset=ROOT/'tickspire.svg'
    if not asset.exists():asset=ROOT.parents[1]/'public/tickspire.svg'
    logo=asset.read_text(encoding='utf8')
    icon='data:image/svg+xml;base64,'+base64.b64encode(logo.encode()).decode('ascii')
    def encode(v):
        if isinstance(v,(np.floating,np.integer,np.bool_)):return v.item()
        raise TypeError(type(v))
    export=json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'),default=encode).replace('<','\\u003c')
    src=(ROOT/'lab.template').read_text(encoding='utf-8')
    js='\n'.join((ROOT/name).read_text(encoding='utf8') for name in ('lab.js','chart.js','evidence.js','session.js','init.js'))
    style=(ROOT/'lab.css').read_text(encoding='utf8')
    page=src.replace('%%LOGO%%',logo).replace('%%ICON%%',icon).replace('%%STYLE%%',style).replace('%%SCRIPT%%',js).replace('%%PAYLOAD%%',export)
    assert '%%' not in page
    tmp=filename.with_suffix('.partial')
    tmp.write_text(page,encoding='utf8')
    tmp.replace(filename)
    print(filename.name,filename.stat().st_size,'bytes, tick replays',sum(map(len,data['tickets'].values())))
if __name__=='__main__':build()

"""Read-only, finite, closed-candle observation of the two locked XAUUSD tests.
No account identifier, open position, permission, order, or trading endpoints.
"""
from history import ROOT, CACHE, OUT, DAY, SYMBOL, connect, checksum, fmt, sec, stamp, ymd, dump, write_arr
from market import Bars, Market, TIME, SNAP
from families import signals_for, eligible_signals
from shortlist import frozen
from second_lock import get_second
from liquidity import qualified
from reclaim import scan
import numpy as np
import time
import json
import hashlib
import argparse

FORWARD=CACHE/'observation'
FORWARD.mkdir(exist_ok=True)
HEADER=OUT/'observation_start.json'
JOURNAL=OUT/'minutes.jsonl'
FINISH=SNAP+21*3600+60
BEGIN=SNAP+8*3600
def locks():
    frozen()
    get_second()
    return {f:checksum(ROOT/f) for f in ('frozen.json','sequence.json')}
def live_time(mt,expected=None):
    q=mt.symbol_info_tick(SYMBOL)
    utc=time.time()
    ac=mt.account_info()
    if not ac or ac.trade_mode!=mt.ACCOUNT_TRADE_MODE_DEMO or ac.currency!='USD' or not mt.terminal_info().connected:
        raise RuntimeError('Demo data unavailable')
    if not q or q.bid<=0 or q.ask<q.bid:raise ValueError('Quote unavailable')
    offset=int(round((q.time-utc)/3600))*3600 if expected is None else expected
    drift=utc+offset-q.time_msc/1000.
    if abs(drift)>25 or offset not in (7200,10800):raise ValueError('Stale quote or unexpected server clock')
    return dict(captured_utc=fmt(utc),offset=offset,ms=int(q.time_msc),
                age=round(drift,3),bid=round(q.bid,2),ask=round(q.ask,2),cut=int(q.time//60*60))
def fetch(mt,k,start,end):
    data=mt.copy_rates_range(SYMBOL,getattr(mt,'TIMEFRAME_'+k),stamp(start),stamp(end-1))
    if data is None or not len(data):
        raise ValueError('No completed '+k)
    data=data[(data['time']>=start)&(data['time']+TIME[k]<=end)]
    if not len(data):raise ValueError('Insufficient '+k)
    return data
def initial(mt):
    lock=locks()
    if HEADER.exists():
        start=json.loads(HEADER.read_text())
        if start['locks']!=lock or start['sha256']!=checksum(FORWARD/'baseline.npy'):
            raise ValueError('Prospective receipt verification failed')
        return start
    receipt=live_time(mt,7200)
    if not SNAP<receipt['cut']<BEGIN:raise ValueError('Pre-window registration is closed')
    bars=fetch(mt,'M1',SNAP,receipt['cut'])
    if bars['time'][-1]+60!=receipt['cut']:raise ValueError('Missing latest minute')
    write_arr(FORWARD/'baseline.npy',bars)
    receipt.update(symbol=SYMBOL,locks=lock,first=fmt(bars[0]['time']),n=len(bars),
          sha256=checksum(FORWARD/'baseline.npy'),start=fmt(BEGIN),end_exclusive=fmt(FINISH),
          status='Prospective observation. No orders. Both unapproved. No change to the two rules.')
    dump(receipt,HEADER)
    return receipt
def get_frames(mt,cut):
    # A dummy next-open timestamp lets the detector finish the last *closed*
    # M1. Its price is the previous close. Never use the dummy for a fill.
    frames={}
    for k,days in [('M1',7),('M5',14),('M15',30),('H1',90),('H4',180),('D1',300)]:
        a=fetch(mt,k,cut//DAY*DAY-days*DAY,cut)
        if k=='M1':
            if a['time'][-1]!=cut-60:raise ValueError('Latest minute missing')
            tail=a[-1:].copy()
            for c in ('open','high','low','close'):tail[c]=a['close'][-1]
            tail['time']=cut;tail['tick_volume']=0
            a=np.concatenate((a,tail))
        frames[k]=Bars.native(k,a)
    return Market(until=cut+60,start=cut//DAY*DAY-2*DAY,frames=frames,source='MT5 observed prefix')
def detect(m):
    p,_=frozen()
    r,filters,_=get_second()
    return {'A':eligible_signals(m,signals_for(m,p.detector),p),
            'B':qualified(scan(m,r.sequence()),r,filters)}
def describe(raw,begin,end):
    keys=['when','source','d','formed','known','edge','far','touch','wick','signal','spread','signal_bid','H1_atr','m1atr']
    return {k:([] if not len(z) else z.loc[(z.when>=begin)&(z.when<=end),keys].round(6).to_dict('records')) for k,z in raw.items()}
def examine(mt,receipt,begin):
    # Record everything since the preceding prefix, also when a polling gap occurred.
    now=live_time(mt,receipt['offset'])
    cut=now['cut']
    if cut<begin:raise ValueError('No new completed bar')
    m=get_frames(mt,cut)
    now['signals']=describe(detect(m),begin,cut)
    b=m.M1
    now['last']=[int(v[-2]) for v in [b.t,b.o,b.h,b.l,b.c,b.sp,b.v]]
    now['covered_from']=begin
    now['processed_utc']=fmt(time.time())
    now['after_close_s']=round(time.time()+receipt['offset']-cut,3)
    return now
def append(note,previous):
    note['previous']=previous
    line=json.dumps(note,sort_keys=True,separators=(',',':'),allow_nan=False)
    with JOURNAL.open('a',encoding='utf8',newline='\n') as file:file.write(line+'\n')
    return hashlib.sha256(line.encode()).hexdigest()
def journal():
    previous=checksum(HEADER)
    rows=[]
    if JOURNAL.exists():
        for line in JOURNAL.read_text(encoding='utf8').splitlines():
            item=json.loads(line)
            if previous!=item['previous']:raise ValueError('Journal chain broken')
            previous=hashlib.sha256(line.encode()).hexdigest()
            rows.append(item)
    return previous,rows
def session(mt,start):
    prev,rows=journal()
    last=max([r.get('cut',0) for r in rows]+[start['cut']-60])
    offset=start['offset']
    count=0
    while last<FINISH-60 and time.time()+offset<FINISH:
        next_at=last+60
        delta=next_at+2-offset-time.time()
        if delta>0:time.sleep(min(delta,60))
        if time.time()+offset>=FINISH:break
        try:
            note=examine(mt,start,next_at)
        except (ValueError,RuntimeError,AttributeError) as ex:
            count+=1
            if count in (1,3) or count%60==0:
                prev=append(dict(utc=fmt(time.time()),error=str(ex)),prev)
                print('Observation interrupted',str(ex),flush=True)
            time.sleep(5 if count<=3 else 45)
            continue
        count=0
        prev=append(note,prev)
        last=note['cut']
        if last%3600==0 or any(note['signals'].values()) or last==start['cut']:
            print('Closed through',fmt(last),'candidates',note['signals'],flush=True)
    print('Observation finished',fmt(last),prev,flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--session',action='store_true')
    parser.add_argument('--probe',action='store_true')
    flags=parser.parse_args()
    mt=connect()
    try:
        s=initial(mt)
        print(s,flush=True)
        if flags.probe:print(examine(mt,s,SNAP))
        if flags.session:session(mt,s)
    finally:mt.shutdown()

"""Read-only XAUUSD data capture. Dates use the original MT5 bar labels."""
from pathlib import Path
from datetime import datetime, timedelta, timezone
import json, hashlib, time, sys, argparse
import numpy as np

ROOT=Path(__file__).resolve().parent
CACHE=ROOT/'cache'
OUT=ROOT/'outputs'
TICKS=CACHE/'quotes'
for p in (CACHE,OUT,TICKS):p.mkdir(exist_ok=True)
SYMBOL='XAUUSD'
DAY=86400
def sec(s):return int(np.datetime64(s,'s').astype('int64'))
def fmt(t):return datetime.fromtimestamp(int(t),timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
def stamp(t):return datetime.fromtimestamp(int(t),timezone.utc)
def ymd(t):return fmt(t)[:10]
def checksum(file):
    with open(file,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def dump(obj,file):
    def default(k):
        if isinstance(k,(np.integer,np.floating,np.bool_)):return k.item()
        if isinstance(k,np.ndarray):return k.tolist()
        raise TypeError(type(k))
    file=Path(file)
    tmp=file.with_name(file.name+'.partial')
    tmp.write_text(json.dumps(obj,default=default,indent=2,allow_nan=False),encoding='utf-8')
    tmp.replace(file)
def write_arr(dest,arr):
    tmp=dest.with_suffix('.partial')
    with tmp.open('wb') as f:np.save(f,arr,allow_pickle=False)
    tmp.replace(dest)
def connect():
    import MetaTrader5 as mt
    if not mt.initialize(timeout=20000):raise RuntimeError('Unable to initialize MT5')
    a=mt.account_info()
    s=mt.symbol_info(SYMBOL)
    if not a or a.trade_mode!=mt.ACCOUNT_TRADE_MODE_DEMO or not mt.terminal_info().connected:
        raise RuntimeError('Connected demo required for live data')
    if not s or a.currency!='USD' or s.digits!=2 or s.point!=.01 or s.trade_contract_size!=100 or s.chart_mode!=0:
        raise RuntimeError('Check USD gold contract before continuing')
    return mt
def frame(k):
    return np.load(CACHE/(k+'.npy'),mmap_mode='r',allow_pickle=False)
def capture(mt):
    # Fixed historical snapshot, ending at the last completed day when work started.
    # Re-read the entire dataset to check that it is stable relative to the earlier experiment.
    stop=sec("2026-12-17")
    last=sec('2026-12-16')
    if stop>time.time()+7200:raise ValueError('End exceeds last broker session')
    data={'clock':'broker','end_exclusive':fmt(stop),'contract':100,'frames':{}}
    prior=ROOT.parent/'xau-scalper'/'cache'
    s=mt.symbol_info(SYMBOL)
    data['symbol']={k:getattr(s,k) for k in ['name','trade_contract_size','trade_tick_size','point','digits','volume_min','volume_step','trade_tick_value_loss','currency_profit']}
    for k in ['D1','H4','H1','M15','M5','M1']:
        tf=getattr(mt,'TIMEFRAME_'+k)
        anchor=stop
        parts=[]
        while anchor>sec('1990-01-01'):
            rows=mt.copy_rates_from(SYMBOL,tf,stamp(anchor-1),400000)
            if rows is None:
                if mt.last_error()[0] in (1,-4) and parts:break
                raise RuntimeError((k,mt.last_error()))
            rows=rows[rows['time']<anchor]
            if not len(rows):break
            parts.append(rows)
            anchor=int(rows['time'][0])
        arr=np.concatenate(parts[::-1])
        if not np.all(np.diff(arr['time'])>0) or arr['time'][-1]<last:raise ValueError(k)
        for col in ['open','high','low','close']:
            if np.any(~np.isfinite(arr[col])|(arr[col]<=0)|(arr[col]<arr['low'])|(arr[col]>arr['high'])):raise ValueError(k+' bad OHLC')
        dest=CACHE/(k+'.npy')
        write_arr(dest,arr)
        info=dict(n=len(arr),first=fmt(arr['time'][0]),last=fmt(arr['time'][-1]),zero_spread=int((arr['spread']==0).sum()),sha256=checksum(dest))
        prev=prior/(k+'.npy')
        if prev.exists():
            old=np.load(prev,mmap_mode='r')
            overlap=arr[arr['time']<last]
            info['previous_identical']=bool(np.array_equal(overlap,old))
        data['frames'][k]=info
        print(k,info,flush=True)
    dump(data,CACHE/'data.json')
def quote_file(day):return TICKS/(ymd(day)+'.npy')
DTYPE=np.dtype([('ms','i4'),('bid','i4'),('ask','i4'),('isbid','?')])
def read(mt,start,end):
    raw=mt.copy_ticks_range(SYMBOL,stamp(start),stamp(end)-timedelta(milliseconds=1),mt.COPY_TICKS_ALL)
    if raw is None:raise ValueError('No response '+ymd(start))
    if np.any(raw['time_msc']<start*1000) or np.any(raw['time_msc']>=end*1000):raise ValueError('bounds')
    if np.any(np.diff(raw['time_msc'])<0):raise ValueError('ordering')
    out=np.empty(len(raw),dtype=DTYPE)
    out['ms']=(raw['time_msc']-(start//DAY*DAY)*1000).astype(np.int32)
    for k in ('bid','ask'):
        out[k]=np.rint(100*raw[k]).astype(np.int32)
    out['isbid']=(raw['flags'] & mt.TICK_FLAG_BID)!=0
    return out
def validate(t,day,bars):
    bid=t[t['isbid']]
    if not len(bid):return bars['time'].tolist()
    ids,first,n=np.unique(bid['ms']//60000,return_index=True,return_counts=True)
    ts=day+ids.astype('i8')*60
    ix=np.minimum(np.searchsorted(ts,bars['time']),len(ts)-1)
    ok=(ts[ix]==bars['time'])&(bars['tick_volume']==n[ix])
    p=bid['bid']
    for key,calc in [('open',p[first]),('high',np.maximum.reduceat(p,first)),('low',np.minimum.reduceat(p,first)),('close',p[first+n-1])]:
        ok&=np.rint(bars[key]*100)==calc[ix]
    bad=(t['bid']<=0)|(t['ask']<t['bid'])
    return np.union1d(np.union1d(bars['time'][~ok],np.setdiff1d(ts,bars['time'])),day+(t['ms'][bad]//60000).astype('i8')*60).astype('i8').tolist()
def daily(mt,begin='2025-05-26'):
    m=frame('M1');times=m['time'].copy()
    calendar=frame('D1')['time']
    days=calendar[calendar>=sec(begin)]
    log={}
    for i,day in enumerate(days[::-1]):
        day=int(day)
        file=quote_file(day)
        lo,hi=np.searchsorted(times,[day,day+DAY]);bars=m[lo:hi]
        if not file.exists():
            for trial in range(3):
                try:
                    t=read(mt,day,day+DAY)
                    if len(t):break
                except ValueError as err:
                    if trial==2:raise
                time.sleep(.2)
            if not len(t):
                print('MT5 no archive',ymd(day),flush=True)
                log[ymd(day)]={'count':0,'minutes':len(bars),'bad':bars['time'].tolist()}
                continue
        else:t=np.load(file,mmap_mode='r')
        bad=validate(t,day,bars)
        if bad and len(bad)<30 and not file.exists():
            # Retry isolated discrepancies from the same archive. Replace only whole minutes.
            for stamp0 in bad:
                replacement=read(mt,stamp0,stamp0+60)
                before,after=np.searchsorted(t['ms'],[(stamp0-day)*1000,(stamp0-day+60)*1000])
                one=bars[bars['time']==stamp0]
                if len(replacement) and not validate(replacement,day,one):
                    t=np.concatenate([t[:before],replacement,t[after:]])
            bad=validate(t,day,bars)
        if not file.exists():write_arr(file,t)
        log[ymd(day)]={'count':len(t),'minutes':len(bars),'bad':bad,'sha256':checksum(file)}
        if i%15==0:
            dump(log,CACHE/'quote_status.json')
            print(i+1,'/',len(days),ymd(day),len(t),len(bad),flush=True)
    dump(log,CACHE/'quote_status.json')
    print('days, total quotes, gaps',len(log),sum(v['count'] for v in log.values()),sum(len(v['bad']) for v in log.values()),flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('part',choices=['candles','ticks','both'])
    args=parser.parse_args()
    mt=connect()
    try:
        if args.part in ('candles','both'):capture(mt)
        if args.part in ('ticks','both'):daily(mt)
    finally:mt.shutdown()

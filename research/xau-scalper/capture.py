"""Read-only MT5 history export. Raw MT5 server timestamps are kept consistent across frames."""
from pathlib import Path
from datetime import datetime,timezone
import json,time,hashlib
import MetaTrader5 as mt
import numpy as np
ROOT=Path(__file__).resolve().parent
CACHE=ROOT/'cache'
CACHE.mkdir(exist_ok=True)
SYMBOL='XAUUSD'
CUT=int(datetime(2026,12,16,tzinfo=timezone.utc).timestamp())
def stamp(t):
    return datetime.fromtimestamp(int(t),timezone.utc)
def iso(t):return stamp(t).strftime('%Y-%m-%d %H:%M')
def connect():
    if not mt.initialize(timeout=15000):raise RuntimeError(mt.last_error())
    a=mt.account_info()
    s=mt.symbol_info(SYMBOL)
    if not a or a.trade_mode!=mt.ACCOUNT_TRADE_MODE_DEMO or not mt.terminal_info().connected:raise RuntimeError('Connect the MT5 demo feed')
    if a.currency!='USD' or s.point!=.01 or s.trade_contract_size!=100 or s.chart_mode!=0:raise RuntimeError('Check contract specification')
    return s
def history(frame):
    tf=getattr(mt,'TIMEFRAME_'+frame)
    right=CUT
    parts=[]
    for page in range(100):
        for retry in range(4):
            rows=mt.copy_rates_from(SYMBOL,tf,stamp(right-1),400000)
            if rows is not None and len(rows):break
            if mt.last_error()[0] not in (1,-4) and retry==3:raise RuntimeError(mt.last_error())
            time.sleep(.35)
        if rows is None or not len(rows):break
        rows=rows[rows['time']<right]
        if not len(rows):break
        if np.any(np.diff(rows['time'])<=0):raise ValueError('Invalid page order')
        parts.append(rows)
        right=int(rows['time'][0])
        print(frame,page+1,len(rows),iso(right),flush=True)
    if not parts:raise ValueError(frame)
    arr=np.concatenate(parts[::-1])
    for k in ['open','high','low','close']:
        if not np.all(np.isfinite(arr[k]) & (arr[k]>0) & (arr[k]>=arr['low']) & (arr[k]<=arr['high'])):raise ValueError(frame+' invalid OHLC')
    older=mt.copy_rates_range(SYMBOL,tf,stamp(631152000),stamp(right-1))
    if older is not None and np.any(older['time']<right):raise ValueError('Earlier history found, retry export')
    out=CACHE/(frame+'.npy')
    np.save(out,arr,allow_pickle=False)
    rec=dict(count=len(arr),first=iso(arr['time'][0]),last=iso(arr['time'][-1]),sha256=hashlib.file_digest(out.open('rb'),'sha256').hexdigest(),zero_spread=int(np.sum(arr['spread']==0)))
    print(frame,rec,flush=True)
    return rec
if __name__=='__main__':
    try:
        s=connect()
        meta={'cut_exclusive':iso(CUT),'symbol':SYMBOL,'clock':'MT5 native','spec':{k:getattr(s,k) for k in 'trade_contract_size point digits trade_tick_size trade_tick_value_loss volume_min volume_step currency_profit'.split()},'frames':{}}
        for f in ('D1','H4','H1','M15','M5','M1'):
            meta['frames'][f]=history(f)
            (CACHE/'data.json').write_text(json.dumps(meta,indent=2))
    finally:mt.shutdown()


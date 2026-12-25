"""Read only archived quote windows for the scheduled holdout entries. Strict M1 reconciliation."""
from capture import *
import pandas as pd
FOLDER=CACHE/'ticks'
FOLDER.mkdir(exist_ok=True)
def export():
    entries=pd.read_csv(ROOT/'outputs'/'holdout_base.csv')
    planned=pd.to_datetime(entries.entry).astype('int64')//10**9
    extra=pd.read_csv(CACHE/'opportunities.csv').entry
    first=int(pd.Timestamp('2025-06-01').timestamp())
    stamps=np.union1d(planned,extra[extra>=first])
    try:
        connect()
        for i,t in enumerate(stamps[::-1]):
            t=int(t)
            file=FOLDER/f'{t}.npz'
            if file.exists():continue
            for trial in range(2):
                r=mt.copy_ticks_range(SYMBOL,stamp(t),stamp(t+121*60),mt.COPY_TICKS_ALL)
                if r is not None and len(r):break
                time.sleep(.05)
            if r is None or not len(r):
                print('missing',iso(t),mt.last_error(),flush=True)
                continue
            keep=(r['time_msc']>=t*1000)&(r['time_msc']<(t+121*60)*1000)
            r=r[keep]
            if np.any(np.diff(r['time_msc'])<0):raise ValueError('unordered')
            np.savez_compressed(file,ms=(r['time_msc']-t*1000).astype(np.int32),
                bid=np.rint(r['bid']*100).astype(np.int32),ask=np.rint(r['ask']*100).astype(np.int32),
                isbid=(r['flags']&mt.TICK_FLAG_BID)!=0)
            if i%10==0:print(i,iso(t),len(r),flush=True)
    finally:mt.shutdown()
if __name__=='__main__':export()

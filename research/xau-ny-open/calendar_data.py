"""Record the official cash-session schedule and an independent MT5 clock check.
Run only to refresh the calendar, not for a backtest. No orders, account data or settings."""
from pathlib import Path
import sys,datetime as dt
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'.deps'))
import exchange_calendars as xc
import numpy as np, pandas as pd
def build():
    sessions=xc.get_calendar("XNYS",start="2004-06-11",end="2026-12-16").schedule
    table=pd.DataFrame({'date':sessions.index.strftime('%Y-%m-%d')})
    for k in ['open','close']:
        u=sessions[k].dt.tz_convert('America/New_York')
        table[k+'_ny']=u.dt.strftime('%H:%M').values
        old=u.dt.tz_convert('Europe/Berlin').dt.strftime('%H:%M')
        modern=u.dt.tz_convert('Europe/Helsinki').dt.strftime('%H:%M')
        table[k+'_server']=np.where(table.date<'2011-05-09',old,modern)
        table[k+'_utc']=u.dt.tz_convert('UTC').dt.strftime('%H:%M').values
    assert (table.open_ny=='09:30').all()
    print('XNYS',xc.__version__,len(table),table.open_server.value_counts().to_dict(),flush=True)
    table.to_csv(ROOT/'sessions.csv',index=False)
    return table

def observe(session):
    import MetaTrader5 as mt
    if not mt.initialize(timeout=12000):raise ValueError('MT5 unavailable')
    try:
        rows=[]
        for year in range(2026,2003,-1):
            date=lambda y:dt.datetime(y,1,1,tzinfo=dt.timezone.utc)
            data=mt.copy_rates_range('MSFT',mt.TIMEFRAME_M15,date(year),date(year+1)-dt.timedelta(seconds=1))
            if data is None or not len(data):
                if not rows:raise RuntimeError(mt.last_error())
                break
            t=data['time']//60
            ix=np.flatnonzero(np.r_[True,t[1:]//1440!=t[:-1]//1440])
            d=pd.to_datetime(t[ix],unit='m')
            rows.append(pd.DataFrame(dict(date=d.strftime('%Y-%m-%d'),stock_open=d.strftime('%H:%M'))))
            merged=session.merge(pd.concat(rows),on='date',how='left')
            merged[['date','stock_open']].to_csv(ROOT/'broker_open.csv',index=False)
            print(year,len(d),flush=True)
        matched=merged.dropna()
        print(len(matched),matched.date.min(),matched.date.max(),(matched.open_server==matched.stock_open).sum())
        print(pd.crosstab(matched.date.str[:4],matched.stock_open).iloc[:,-6:].to_string()[:780])
    finally:mt.shutdown()
if __name__=='__main__':observe(build())

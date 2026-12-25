"""Common bar representation. All prices are integer gold cents and times are epoch seconds."""
from types import SimpleNamespace
from history import CACHE, OUT, DAY, frame, fmt, sec, ymd, dump, checksum
import pandas as pd
import numpy as np
import json
TIME={'M1':60,'M5':300,'M15':900,'H1':3600,'H4':14400,'D1':86400}
FIRST=sec('2004-01-01')
TUNE=sec('2023-01-01')
RECENT=sec('2025-01-01')
QUOTED=sec('2025-06-01')
SNAP=sec('2026-12-17')
def cents(x):
    return np.rint(x*100).astype('i4')
def lag(x,n=1):
    y=np.roll(x,n);y[:n]=x[0]
    return y
def rolling(x,n,method='mean',delay=0):
    return getattr(pd.Series(x).rolling(n),method)().shift(delay).to_numpy()
def ema(x,n):
    return pd.Series(x).ewm(span=n,adjust=False).mean().to_numpy()
def qceil(x,step):
    return (np.ceil(np.array(x)/step)*step).astype('i4')
def last_before(times,at):
    return np.searchsorted(times,at,side='right')-1
class Bars:
    def __init__(self,k,t,op,hi,lo,cl,tv,spread,ask=None):
        self.k=k
        self.step=TIME[k]
        self.t=np.ascontiguousarray(t,dtype='i8')
        self.o,self.h,self.l,self.c=[np.ascontiguousarray(x,dtype='i4') for x in (op,hi,lo,cl)]
        self.v=np.ascontiguousarray(tv,dtype='i8')
        self.sp=np.ascontiguousarray(spread,dtype='i4')
        self.ask=ask
        if len(self.t)==0 or not np.all(self.t[1:]>self.t[:-1]) or np.any(self.t%60):
            raise ValueError('Timestamps '+k)
        if not np.all((self.l>0)&(self.l<=np.minimum(self.o,self.c))&(self.h>=np.maximum(self.o,self.c))):
            raise ValueError('OHLC '+k)
        self.atr=rolling(np.maximum(self.h,lag(self.c))-np.minimum(self.l,lag(self.c)),14)
        if k!='M1':
            self.e20=ema(self.c,20)
            self.e50=ema(self.c,50)
            self.slope=self.e20-lag(self.e20,3)
            self.hi12=rolling(self.h,12,'max')
            self.lo12=rolling(self.l,12,'min')
        else:
            spr=lag(self.sp)
            self.estimate=np.where((spr<=0)|(self.t-lag(self.t)!=60),50,np.maximum(20,spr+5)).astype('i4')
            self.base_spread=self.estimate if ask is None else ask[0]-self.o
    def ix(self,at):
        """Index of last fully closed bar, or -1 if unavailable."""
        return last_before(self.t,at-self.step)
    @classmethod
    def native(cls,k,a):
        return cls(k,a['time'],*[cents(a[p]) for p in ('open','high','low','close')],a['tick_volume'],a['spread'])
    def __len__(self):
        return len(self.t)
class Market:
    def __init__(self,until=SNAP,start=FIRST,frames=None,source='MT5'):
        self.until=until
        self.start=start
        self.src=source
        for k,step in TIME.items():
            if frames is None:
                a=frame(k)
                lo,hi=np.searchsorted(a['time'],[start,until-step+1])
                x=Bars.native(k,a[lo:hi])
            else:
                x=frames[k]
                if x.t[-1]+step>until:raise ValueError('Forming candle '+k)
            setattr(self,k,x)
    def trading_days(self,start=None,end=None):
        days=self.D1.t
        return days[(days>=(self.start if start is None else start))&(days<(self.until if end is None else end))]
def aggregate(m,k):
    key=m.t//TIME[k]
    first=np.r_[0,np.flatnonzero(key[1:]!=key[:-1])+1]
    last=np.r_[first[1:]-1,len(m.t)-1]
    return Bars(k,key[first]*TIME[k],m.o[first],np.maximum.reduceat(m.h,first),np.minimum.reduceat(m.l,first),
        m.c[last],np.add.reduceat(m.v,first),m.sp[last])
def audit():
    z=Market()
    details={}
    for k in ['M5','M15','H1','H4','D1']:
        y=aggregate(z.M1,k)
        x=getattr(z,k)
        same,ia,ib=np.intersect1d(x.t,y.t,assume_unique=True,return_indices=True)
        match=np.logical_and.reduce([getattr(x,v)[ia]==getattr(y,v)[ib] for v in ['o','h','l','c']])
        details[k]=dict(native=len(x),aggregate=len(y),same_time=len(same),prices_match=int(match.sum()))
    status=json.loads((CACHE/'quote_status.json').read_text())
    recent=[v for k,v in status.items() if k>='2025-06-01']
    details['recent_quote_archive']=dict(days=len(recent),rows=sum(v['count'] for v in recent),
        m1=sum(v['minutes'] for v in recent),failed=sum(len(v['bad']) for v in recent))
    dump(details,OUT/'coverage.json')
    print(details)
if __name__=='__main__':audit()

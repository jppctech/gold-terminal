"""One deterministic gold opening-range test. Integer cents and MT5 wall-clock minutes."""
from dataclasses import dataclass,asdict
from pathlib import Path
import hashlib,heapq,json
import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent
CACHE=ROOT/'cache'
OUT=ROOT/'results'
CACHE.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)
MT=ROOT.parent/'xau-retest'/'cache'
PACK=ROOT.parent/'xau-patterns'/'cache'/'XAUUSD_m1.npz'
if (ROOT/'XAUUSD_m1.npz').exists():PACK=ROOT/'XAUUSD_m1.npz'
def digest(p):
    with open(p,'rb') as fh:return hashlib.file_digest(fh,'sha256').hexdigest()
def epoch(x):return int(np.datetime64(str(x),'m').astype('i8'))
def date_label(m):return str(np.datetime64(int(m),'m')).replace('T',' ')
def hm(s):
    h,m=map(int,s.split(':'))
    return h*60+m
def clock(v):
    h,m=divmod(int(v)%1440,60)
    return f'{h:02d}:{m:02d}'
def market():
    if digest(PACK)!='43fa25e3eb756679cf1da3743f05b8bb7071aaeae013f075de3c8c7610021d0f':raise ValueError('Check history fingerprint')
    with np.load(PACK,allow_pickle=False) as z:
        t=z['minute'].cumsum(dtype='i8');c=z['price'].cumsum(dtype='i4')
        x=np.column_stack([c+z[k].astype('i4') for k in ('open','high','low')]+[c,z['spread'].astype('i4')])
    assert (np.diff(t)>0).all()
    return t,x
def calendar():
    rows=pd.read_csv(ROOT/'sessions.csv')
    assert rows.date.is_unique and (rows.open_ny=='09:30').all()
    t=pd.to_datetime(rows.date+' 09:30').dt.tz_localize('America/New_York')
    broker=np.where(rows.date<'2011-05-09',t.dt.tz_convert('Europe/Berlin').dt.strftime('%H:%M'),
                    t.dt.tz_convert('Europe/Helsinki').dt.strftime('%H:%M'))
    assert (broker==rows.open_server).all()
    assert (t.dt.tz_convert('UTC').dt.strftime('%H:%M')==rows.open_utc).all()
    rows['start']=rows.date.map(epoch)+rows.open_server.map(hm)
    rows['deadline']=rows.start+rows.close_ny.map(hm)-570-1
    return rows

@dataclass(frozen=True,slots=True)
class Zone:
    side:int
    origin:int
    known:int
    front:int
    far:int

def departures(t,x):
    """Every candidate is a complete 4 x 5-minute sequence. The origin cannot be reused."""
    begin=np.flatnonzero(t%5==0)
    begin=begin[begin+4<len(t)]
    begin=begin[t[begin+4]-t[begin]==4]
    minutes=t[begin]
    r=begin[:,None]+np.arange(5)
    o=x[begin,0];h=x[r,1].max(axis=1);l=x[r,2].min(axis=1);c=x[begin+4,3]
    ok=(minutes[3:]-minutes[:-3])==15
    both=[]
    for d in [1,-1]:
        top=h if d==1 else -l
        far=l if d==1 else -h
        level=np.maximum.reduce([top[2:-1],top[1:-2],top[:-3]])
        i=3+np.flatnonzero(ok&(d*c[3:]>level)&(d*c[3:]>d*o[3:]))
        ref=i[:,None]-np.arange(1,4)
        opposite=d*c[ref]<d*o[ref]
        dist=opposite.argmax(axis=1)+1
        valid=opposite.any(axis=1)
        i=i[valid];dist=dist[valid]
        b=i-dist
        first=np.r_[True,b[1:]!=b[:-1]] if len(b) else np.empty(0,dtype=bool)
        i=i[first];b=b[first]
        at=np.maximum(i[:,None]-np.arange(4),b[:,None])
        low=np.min(far[at],axis=1)
        for a,k,f,back in zip(minutes[b],minutes[i]+5,o[b],d*low):
            both.append(Zone(d,int(a),int(k),int(f),int(back)))
    return sorted(both,key=lambda z:z.known)

class Inventory:
    """Track only confirmed levels. A single later touch consumes a level."""
    def __init__(self,zones):
        self.q={1:[],-1:[]}
        self.stream=iter(zones)
        self.next=next(self.stream,None)
    def update(self,now,high,low):
        touched=[]
        for d,price in ((1,low),(-1,-high)):
            q=self.q[d]
            while q and -q[0][0]>=price:
                z=heapq.heappop(q)[-1]
                if high>=min(z.front,z.far) and low<=max(z.front,z.far):touched.append(z)
        # Confirmations at this close may be used from the following minute.
        while self.next is not None and self.next.known<=now:
            z=self.next
            assert z.known==now
            heapq.heappush(self.q[z.side],(-z.side*z.front,-z.known,z))
            self.next=next(self.stream,None)
        return touched
    def closest(self,side):
        return self.q[side][0][-1] if self.q[side] else None

def direction(c,high,low):
    return 1 if c>high else -1 if c<low else 0

class Session:
    def __init__(self,a):
        self.start=int(a.start);self.deadline=int(a.deadline);self.active=None
        self.bias=0;self.broken=0;self.entries=[];self.i=self.start
        self.high=-1;self.low=10**8;self.stopped=False
        self.log=dict(date=a.date,open_mt=a.open_server,close_ny=a.close_ny,high=None,low=None,
                      breakout='',side='',close_px=None,wick_bars=0,touches=0,confirmed=0,opposing=0,
                      incomplete=False,cancelled=False)
    def accept(self,m,op,h,l,c,touched,book):
        if self.stopped or m>=self.deadline-1:return
        if m!=self.i:
            self.stopped=True;self.log['incomplete']=True
            return
        self.i+=1
        now=m+1
        if m<self.start+15:
            self.high=max(self.high,h);self.low=min(self.low,l)
            if now==self.start+15:self.log.update(high=self.high/100,low=self.low/100)
            return
        if (m-self.start)%5==0:self.pierced=False
        self.pierced|=(h>self.high or l<self.low)
        if (now-self.start)%5==0:
            side=direction(c,self.high,self.low)
            if self.bias and side==-self.bias:
                self.stopped=True;self.log['cancelled']=True
                return
            if not self.bias:
                if side:
                    self.bias=side;self.broken=now
                    self.log.update(breakout=clock(now-self.start+570),side='BUY' if side>0 else 'SELL',close_px=c/100)
                elif self.pierced:self.log['wick_bars']+=1
                return
        d=self.bias
        if not d:return
        assert m>=self.broken
        if self.active is None:
            for z in touched:
                if z.side==d and z.known>self.start:
                    self.active=z;self.touch=m;self.deep=d*z.far
                    self.log['touches']+=1
                    break
        if self.active is None:return
        z=self.active
        self.deep=min(self.deep,l if d==1 else -h)
        if d*c<d*z.far:
            self.active=None
            return
        if d*c<=d*z.front:return
        self.active=None
        if d*c<=d*op:return
        self.log['confirmed']+=1
        target=book.closest(-d)
        if target is not None:
            assert target.known<=now and d*(target.front-c)>0
            self.log['opposing']+=1
        self.entries.append(dict(date=self.log['date'],start=self.start,end=self.deadline,
            hi=self.high,lo=self.low,broken=self.broken,break_price=int(round(self.log['close_px']*100)),
            d=d,when=now,touch=self.touch,confirm=c,origin=z.origin,known=z.known,
            near=z.front,far=z.far,stop=d*(self.deep-1),aim=target.front if target else 0,
            target_far=target.far if target else 0,target_origin=target.origin if target else 0,
            target_known=target.known if target else 0))

def walk(t,x,schedule,zones):
    # The book updates BEFORE evaluating each M1 close. Outside the session only
    # the high and low between consecutive zone confirmations are relevant.
    inv=Inventory(zones)
    ss=[];events=[]
    o,h,l,c=[x[:,i] for i in range(4)]
    prev=0
    for row in schedule.itertuples(index=False):
        a=Session(row)
        start,end=np.searchsorted(t,[row.start,row.deadline-1])
        while prev<start:
            cut=start if inv.next is None else min(start,int(np.searchsorted(t,inv.next.known)))
            assert cut>prev
            inv.update(int(t[cut-1])+1,int(h[prev:cut].max()),int(l[prev:cut].min()))
            prev=cut
        for i in range(start,end):
            m=int(t[i]);high=int(h[i]);low=int(l[i])
            hit=inv.update(m+1,high,low)
            a.accept(m,int(o[i]),high,low,int(c[i]),hit,inv)
        if a.i<a.deadline-1 and not a.stopped:a.log['incomplete']=True
        prev=end;ss.append(a.log);events.extend(a.entries)
    return pd.DataFrame(ss),pd.DataFrame(events)

def detect():
    t,x=market()
    dates=calendar()
    print('History',len(t),date_label(t[0]),date_label(t[-1]),'cash sessions',len(dates),flush=True)
    zones=departures(t,x)
    print('Confirmed zones',len(zones),flush=True)
    days,entries=walk(t,x,dates,zones)
    assert (entries.broken>=entries.start+20).all() and (entries.touch>=entries.broken).all()
    assert (entries.touch>=entries.known).all() and (entries.when>entries.touch).all()
    assert (entries.target_known<=entries.when).all() and (entries.when<entries.end).all()
    OUT.mkdir(exist_ok=True)
    days.to_csv(OUT/'sessions.csv',index=False)
    entries.to_csv(CACHE/'events.csv',index=False)
    print('Complete range',days.high.count(),'breakout',sum(days.side!=''),'confirmed',len(entries),'with target',int((entries.aim>0).sum()))
    return days,entries
if __name__=='__main__':detect()

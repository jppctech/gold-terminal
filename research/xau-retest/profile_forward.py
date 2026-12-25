"""Register C before the window, then evaluate C from the same recorded M1 prefixes."""
from observe import HEADER, JOURNAL, FORWARD, FINISH, SNAP, BEGIN, OUT, ROOT, fmt, checksum, journal, dump
from profile_test import get_third
from market import frame, Market, TIME, Bars, aggregate
from distribution import admitted
from observe import describe
import numpy as np
import time
import json
import sys
REGISTER=OUT/'profile_registration.json'
PROFILE=OUT/'profile_minutes.jsonl'
def register():
    get_third()
    if REGISTER.exists():
        p=json.loads(REGISTER.read_text())
        if p['lock']!=checksum(ROOT/'value.json') or p['baseline']!=checksum(HEADER):raise ValueError('C receipt changed')
        return p
    if time.time()+7200>=BEGIN:raise ValueError('Registration window ended')
    p=dict(captured_utc=fmt(time.time()),lock=checksum(ROOT/'value.json'),baseline=checksum(HEADER),
            entry_start=fmt(SNAP+14*3600),entry_end=fmt(SNAP+19*3600),observation='Use same M1 journal for C')
    dump(p,REGISTER)
    return p
def reconstruct(rows):
    initial=np.load(FORWARD/'baseline.npy')
    data=[r['last'] for r in rows if 'last' in r]
    t=np.empty(len(data),dtype=initial.dtype)
    for i,(at,o,h,l,c,s,v) in enumerate(data):
        t[i]=(at,o/100,h/100,l/100,c/100,v,s,0)
    if len(t)>1 and not np.all(np.diff(t['time'])>0):raise ValueError('Prefix order')
    return np.concatenate([initial,t[t['time']>initial[-1]['time']]])
def unseen(day,cut):
    # Rebuild each TF from the prefix of M1 only. No part of a forming bar.
    day=day[day['time']+60<=cut]
    if int(day['time'][-1])!=cut-60:raise ValueError('Stale journal')
    extra=day[-1:].copy()
    extra['time']=cut;extra['tick_volume']=0
    for c in ('open','high','low'):extra[c]=extra['close']
    old=frame('M1')
    start=old['time'].searchsorted(SNAP-110*86400)
    a=Bars.native('M1',np.concatenate([old[start:],day,extra]))
    frames={'M1':a}
    for k,step in TIME.items():
        if k=='M1':continue
        complete=cut//step*step
        b=a.t.searchsorted(complete)
        raw=np.concatenate([old[start:],day])
        frames[k]=aggregate(Bars.native('M1',raw[:b]),k)
    return Market(until=cut+60,start=SNAP-86400,frames=frames,source='Observed MT5 M1')
def decisions(m):
    rule,_=get_third()
    return admitted(m,rule)
def evaluate(end):
    _,rows=journal()
    data=reconstruct(rows)
    cut=rows[-1].get('cut',0)
    current=min(cut,end)
    if current<=SNAP or current<end:raise ValueError('Incomplete observations')
    return describe({'C':decisions(unseen(data,current))},SNAP,current)['C']
if __name__=='__main__':
    print(register(),flush=True)
    if '--probe' in sys.argv:
        end=journal()[1][-1]['cut']
        print('Prefix through',fmt(end),evaluate(end))
    if '--session' in sys.argv:
        start=SNAP+14*3600;finish=SNAP+19*3600
        if PROFILE.exists() and PROFILE.stat().st_size:
            start=max(start,json.loads(PROFILE.read_text().splitlines()[-1])['cut']+60)
        for end in range(start,finish,60):
            if time.time()+7200>=finish+60:break
            target=end-7200+5
            if target>time.time():time.sleep(target-time.time())
            try:
                events=[x for x in evaluate(end) if x['when']==end]
                note=dict(cut=end,signals=events)
            except ValueError as exc:
                note=dict(cut=end,error=str(exc))
            note['processed_utc']=fmt(time.time())
            with PROFILE.open('a',encoding='utf8') as f:
                f.write(json.dumps(note,allow_nan=False)+'\n')
            if end%3600==0 or note.get('signals'):print(fmt(end),note,flush=True)

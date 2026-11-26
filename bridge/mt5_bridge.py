"""Read-only MT5 desktop bridge. stdout is newline-delimited JSON; no trading calls."""
import os, sys, json, time, math
from datetime import datetime, timezone
import MetaTrader5 as mt5

FRAMES = {'1m':'M1','5m':'M5','15m':'M15','30m':'M30','1h':'H1','4h':'H4','1D':'D1','2m':'M2','3m':'M3','10m':'M10','2h':'H2','3h':'H3','6h':'H6','8h':'H8','12h':'H12','1W':'W1','1M':'MN1'}
OFFSET = int(os.environ.get('MT5_TIME_OFFSET_MINUTES','0')) * 60
COUNT = max(100, min(10000, int(os.environ.get('MT5_HISTORY_BARS','5000'))))
POLL = max(.05, min(2, float(os.environ.get('MT5_POLL_MS','100'))/1000))
TICK_HOURS = max(0,min(24,int(os.environ.get('MT5_TICK_HISTORY_HOURS','2'))))

def emit(kind, **kw):
    print(json.dumps(dict(type=kind, **kw), allow_nan=False, separators=(',',':')), flush=True)

def utc(t): return datetime.fromtimestamp(t, timezone.utc)

def select_symbol():
    configured = os.environ.get('MT5_SYMBOL','').strip()
    if configured:
        candidates = [configured]
    else:
        symbols = mt5.symbols_get() or []
        candidates = [s.name for s in symbols if s.name.upper() in ('XAUUSD','GOLD') or s.name.upper().startswith('XAUUSD')]
        candidates.sort(key=lambda n:(n.upper()!='XAUUSD', n.upper()!='GOLD',len(n),n))
        # If ambiguous, prefer the canonical exact name, otherwise require configuration.
        if len(candidates)>1 and candidates[0].upper()!='XAUUSD':
            raise RuntimeError('Multiple gold symbols; set MT5_SYMBOL: '+', '.join(candidates[:20]))
    for name in candidates:
        if mt5.symbol_select(name,True): return name
    raise RuntimeError('No XAU/USD symbol found; set MT5_SYMBOL to the exact Market Watch name')

def rates(symbol, frame, count):
    data = mt5.copy_rates_from_pos(symbol, getattr(mt5,'TIMEFRAME_'+FRAMES[frame]),0,count)
    if data is None or not len(data):
        return []
    return [dict(time=int(r['time'])-OFFSET,open=float(r['open']),high=float(r['high']),low=float(r['low']),close=float(r['close']),tick_volume=int(r['tick_volume']),spread=int(r['spread']),real_volume=float(r['real_volume'])) for r in data if float(r['low'])>0]

def tick_bars(symbol, start, end, basis):
    data=mt5.copy_ticks_range(symbol,utc(start+OFFSET),utc(end+OFFSET),mt5.COPY_TICKS_ALL)
    if data is None: return []
    bars={}
    for r in data:
        price=float(r[basis]); t=int(r['time'])-OFFSET; b=t//30*30
        if not math.isfinite(price) or price<=0 or t<start or t>end: continue
        if b not in bars: bars[b]=dict(time=b,open=price,high=price,low=price,close=price,tick_volume=0)
        v=bars[b];v['high']=max(v['high'],price);v['low']=min(v['low'],price);v['close']=price;v['tick_volume']+=1
    return list(bars.values())

def run(role):
    path=os.environ.get('MT5_TERMINAL_PATH','').strip()
    if not (mt5.initialize(path,timeout=15000) if path else mt5.initialize(timeout=15000)):
        raise RuntimeError('MT5 initialize: '+str(mt5.last_error()))
    try:
        term=mt5.terminal_info(); account=mt5.account_info()
        if not term or not term.connected or not account: raise RuntimeError('Log into a connected MT5 broker account')
        symbol=select_symbol(); info=mt5.symbol_info(symbol)
        if not info: raise RuntimeError('Symbol info unavailable')
        basis='last' if info.chart_mode==1 else 'bid'
        feed=f'{account.server}|{symbol}|{basis}|offset={OFFSET}'
        emit('hello',feed=feed,symbol=symbol,broker=account.server,basis=basis,contractSize=float(info.trade_contract_size),point=float(info.point),digits=int(info.digits),volumeMin=float(info.volume_min),volumeStep=float(info.volume_step),maxBars=int(term.maxbars),role=role,offsetMinutes=OFFSET//60)
        last=None; last_check=0; last_heartbeat=0
        # Two independent OS processes. Each owns its own MT5 IPC connection.
        # The history worker is deliberately bounded to one request at a time.
        jobs=[(f,min(COUNT,600)) for f in FRAMES]+[(f,COUNT) for f in FRAMES if COUNT>600]
        retry={}; snapshots={}; due={f:0 for f in FRAMES}; seed=None; last_tickbars=0
        while True:
            now=time.monotonic()
            if now-last_check>=3:
                term=mt5.terminal_info(); current_account=mt5.account_info()
                if not term or not term.connected or not current_account: raise RuntimeError('MT5 disconnected')
                if current_account.server!=account.server: raise RuntimeError('Broker changed; reconnecting')
                last_check=now
            if role=='live':
                tick=mt5.symbol_info_tick(symbol)
                if tick is not None:
                    key=(tick.time_msc,tick.bid,tick.ask,tick.last,tick.flags)
                    if key!=last and getattr(tick,basis)>0 and tick.bid>0 and tick.ask>=tick.bid:
                        last=key; ts=int(tick.time_msc)-OFFSET*1000; received=int(time.time()*1000)
                        emit('quote',quote=dict(time=ts//1000,time_msc=ts,price=float(getattr(tick,basis)),bid=float(tick.bid),ask=float(tick.ask),spread=float(tick.ask-tick.bid),receivedAt=received,source='mt5',raw=dict(symbol=symbol,broker=account.server,priceBasis=basis,bid=float(tick.bid),ask=float(tick.ask),spread=float(tick.ask-tick.bid),last=float(tick.last),rawTimeMsc=int(tick.time_msc),clockDeltaMs=ts-received)))
                if now-last_heartbeat>=2:
                    emit('health',connected=True,role=role); last_heartbeat=now
                time.sleep(POLL); continue
            # History: quick start M1/M5/M15, then remaining frames, then deep history.
            if now-last_heartbeat>=2:
                emit('health',connected=True,role=role,loading=bool(jobs or retry),pendingFrames=list(dict.fromkeys([f for f,_ in jobs]+[f for f,_ in retry]))); last_heartbeat=now
            if jobs:
                frame,count=jobs.pop(0)
                emit('progress',role=role,frame=frame,count=count)
                rows=rates(symbol,frame,count)
                if rows: emit('bars',frame=frame,rows=rows)
                if len(rows)<min(count,100): retry[(frame,count)]=time.monotonic()+30
                due[frame]=time.monotonic()+2
            else:
                ready=next((k for k,v in retry.items() if now>=v),None)
                if ready:
                    frame,count=ready; emit('progress',role=role,frame=frame,count=count)
                    rows=rates(symbol,frame,count)
                    if rows: emit('bars',frame=frame,rows=rows)
                    if len(rows)>=min(count,100): del retry[ready]
                    else: retry[ready]=time.monotonic()+60
                else:
                    frame=min(due,key=due.get)
                    if due[frame]<=now:
                        rows=rates(symbol,frame,5)
                        if rows and snapshots.get(frame)!=rows:
                            snapshots[frame]=rows; emit('bars',frame=frame,rows=rows)
                        due[frame]=time.monotonic()+(2 if frame in ('1m','5m','15m') else 8)
                    if now-last_tickbars>=5:
                        tick=mt5.symbol_info_tick(symbol)
                        if tick is not None and tick.time:
                            end=int(tick.time)-OFFSET
                            if seed is None: seed=max(0,end//30*30-TICK_HOURS*3600)
                            if TICK_HOURS and seed<end//30*30-90:
                                stop=min(seed+900,end//30*30-90)
                                rows=tick_bars(symbol,seed,stop-1,basis)
                                if rows: emit('bars',frame='30s',rows=rows)
                                seed=stop
                            else:
                                rows=tick_bars(symbol,end//30*30-90,end,basis)
                                if rows: emit('bars',frame='30s',rows=rows)
                        last_tickbars=time.monotonic()
            time.sleep(.05 if jobs else .2)
    finally: mt5.shutdown()

if __name__=='__main__':
    role=sys.argv[1] if len(sys.argv)>1 else 'live'
    if role not in ('live','history'): raise SystemExit('Invalid role')
    while True:
        try: run(role)
        except KeyboardInterrupt: break
        except Exception as exc:
            emit('health',role=role,connected=False,error=str(exc)); time.sleep(3)

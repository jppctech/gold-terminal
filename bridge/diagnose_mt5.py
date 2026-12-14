"""Read-only terminal / clock diagnostic. Stop Tickspire before running."""
import os, time, json
from datetime import datetime, timezone
from mt5_bridge import mt5, select_symbol

def iso(ms):
    return datetime.fromtimestamp(ms/1000, timezone.utc).isoformat()

path=os.environ.get('MT5_TERMINAL_PATH','').strip()
if not (mt5.initialize(path,timeout=15000) if path else mt5.initialize(timeout=15000)):
    raise SystemExit(str(mt5.last_error()))
try:
    term=mt5.terminal_info(); account=mt5.account_info()
    if not term or not term.connected or not account: raise SystemExit('MT5 not connected')
    symbol=select_symbol(); offsets=[]; previous=None
    print('Broker:',account.server,'Symbol:',symbol,'Max bars:',term.maxbars,flush=True)
    for _ in range(25):
        tick=mt5.symbol_info_tick(symbol); now=time.time_ns()//1_000_000
        if tick and tick.time_msc!=previous:
            previous=tick.time_msc; delta=(tick.time_msc-now)/1000; offsets.append(delta)
            print(json.dumps({'systemUtc':iso(now),'rawTickUtc':iso(tick.time_msc),'rawDeltaSeconds':round(delta,3),'bid':tick.bid,'ask':tick.ask}),flush=True)
        time.sleep(.2)
    if len(offsets)>=3 and min(offsets)>60 and max(offsets)-min(offsets)<10:
        approx=round(sum(offsets)/len(offsets)/60)
        if abs(approx*60-sum(offsets)/len(offsets))<5:
            print('Possible positive timestamp offset (minutes):',approx,'— verify against MT5 broker time before configuring.')
    elif len(offsets)<3: print('Not enough changed timestamps; test again during an active market.')
    else: print('No consistent positive minute-aligned offset identified. Do not guess an offset.')
finally: mt5.shutdown()

"""Build a self-contained program notebook. The upload contains only market inputs."""
import json,inspect
from pathlib import Path
from strategy import ROOT,OUT
from portable import unpack_day

dest=ROOT/'XAUUSD NY open retest.ipynb'
receipt=json.loads((OUT/'portable.json').read_text())
cells=[]
def add(s,code=True):
    ix=len(cells)
    cell=dict(cell_type='code' if code else 'markdown',metadata={'id':f'nyopen-{ix:02}'},
              source=s.strip().splitlines(True))
    if code:cell.update(outputs=[],execution_count=None)
    cells.append(cell)
add("""# XAUUSD · New York opening range
**09:30 ET → 15-minute range → five-minute close → one-minute zone retest → next opposing zone**

Historical research only. This notebook has no broker connection. It rebuilds the signals and replays the trades from market data. Upload **NY-open-data.zip** in the Files panel, then run all. A standard CPU is enough. All times in the trade tables are New York time unless labeled otherwise.

**Risk rules** · 0.10 lots, a minimum 10.00 price move to the next zone, at least 3 units of expected reward for one of planned loss after costs, and one trade per session. The stop is one tick beyond the zone or the retest extreme, whichever is farther. The account starts with an illustrative 10,000 USD and a 4% daily limit. A favorable trade that times out is counted separately from a full target.

**Inputs** · MT5 XAUUSD M1 through December 16, 2026, an XNYS calendar, and bid/ask updates covering all potential orders in the recent window. The file contains no account identifiers or actual orders. The quote archive begins in June 2025. The older candle study uses estimated spreads. The two studies overlap.""",False)
add("""#@title 1 · Check the market package and reconstruct the quote tape
from pathlib import Path
import hashlib, io, os, sys, tempfile, zipfile
import pandas as pd
import numpy as np
bundle = Path('NY-open-data.zip').resolve()
if not bundle.exists():
    from google.colab import files
    print('Choose NY-open-data.zip from the XAUUSD study folder.')
    files.upload()
assert bundle.is_file(), 'Missing NY-open-data.zip'
assert hashlib.sha256(bundle.read_bytes()).hexdigest()=='FINGERPRINT', 'Wrong market snapshot'
work = Path(tempfile.mkdtemp(prefix='ny_gold_'))
(work/'quotes').mkdir()
sys.path.insert(0,str(work))
""".replace('FINGERPRINT',receipt['sha256'])+inspect.getsource(unpack_day)+"""
count=0
with zipfile.ZipFile(bundle) as source:
    for name in ('XAUUSD_m1.npz','sessions.csv','quote_status.json'):
        (work/name).write_bytes(source.read(name))
    for info in source.namelist():
        if info.startswith('tape/') and info.endswith('.npz'):
            q=unpack_day(io.BytesIO(source.read(info)))
            np.save(work/'quotes'/(Path(info).stem+'.npy'),q,allow_pickle=False)
            count+=len(q)
assert count==26564043
print(f'Market verified • {count:,} bid/ask updates across 301 dates with possible orders')""")
for n,file in enumerate(['strategy','replay','study'],2):
    program=(ROOT/(file+'.py')).read_text(encoding='utf-8')
    add(f'#@title {n} · '+dict(strategy='Define opening range, zones and retests',replay='Define bid/ask fills and drawdown accounting',study='Define the fixed historical checks')[file]+
        '\n(work / "'+file+'.py").write_text('+("r'''" + program + "'''")+',encoding="utf-8")\nprint("Ready · '+file+'.py")')
add("""#@title 5 · Replay chronological market data
import importlib
for k in ('study','replay','strategy'):
    sys.modules.pop(k,None)
importlib.invalidate_caches()
from study import analyse
analyse()
stats=pd.read_csv(work/'results'/'performance.csv')
trades=pd.read_csv(work/'results'/'quotes_base_recent.csv')
quotes=stats.query("source=='quotes' and screen=='rule' and cost=='base' and side=='Both'").iloc[0]
print(f'REPLAY COMPLETE • {len(trades)} trades • net {trades.net_usd.sum():,.2f} USD • {int(quotes.targets)} targets • {int(quotes.stops)} stops • {int(quotes.timeouts)} time exits')
assert trades.date.is_unique and (trades.planned_R>=3).all() and (trades.objective>=10).all()""")
add("""#@title 6 · Results and reason for each exit
sel=stats[(stats.screen=='rule') & (((stats.source=='quotes')&((stats.cost=='base')|(stats.side=='Both')))|((stats.source=='bars')&(stats.cost=='base')&(stats.side=='Both')&(stats.window.isin(['history','since_2010','recent']))))]
display(sel[['source','window','cost','side','n','win','targets','stops','timeouts','net','pf','daily','dd','breaches']].round(3))
print('USD net by exit. Win and drawdown columns are percentages. Daily includes floating losses.')
display(trades.groupby('result').net_usd.agg(['count','mean','sum']).round(2))
print('Reached a 10.00 favorable move',int(quotes.at10),'and 15.00',int(quotes.at15))
print('A 10.00 favorable move followed by a stop',int(((trades.best_mark_usd>=98.8)&(trades.result=='Stop')).sum()))
print('Monthly resampling interval for the total USD result',quotes.lo95,quotes.hi95)
import matplotlib.pyplot as plt
fig,axes=plt.subplots(1,2,figsize=(13,3.2))
balance=10000+trades.net_usd.cumsum()
axes[0].plot(pd.to_datetime(trades.date),balance,color='#4c56b2',lw=1.8)
axes[0].axhline(10000,ls='--',color='#757689')
axes[0].set_title('After each closed trade · USD')
axes[0].tick_params(axis='x',rotation=30)
axes[1].bar(['Stop','Time','Target'],trades.result.value_counts().reindex(['Stop','Time','Target']),color=['#d25e4f','#7283b8','#228074'])
axes[1].set_title('Exit count')
fig.tight_layout()
plt.show()
display(trades[['date','side','or_high','or_low','break_ny','touch_ny','entry_ny','entry','stop','target','result','net_usd']].tail(10))
print('REVIEW COMPLETE • all values come from the replay above')""")
add("""### Reading the study
The first M5 close strictly outside the 09:30–09:45 range sets the direction. A wick or equal close does not qualify. A zone comes from the last opposing candle in the three M5 bars before a directional close through their extremes. The M1 retest must return outside the zone in the trade direction. A close through the far side invalidates the entry. The nearest confirmed, untested opposing zone sets the target. A close at the opposite opening-range boundary only cancels if it crosses it. Exits use the first quote from the last minute of the cash session.

The broker price clock was checked against another gold series. The calendar uses Berlin offsets before May 9, 2011 and Helsinki after the switch. Pre-2010 conversion remains an estimate. The quote study uses 250 ms delay, 0.05 price slippage on each side and 0.70 USD round trip commission. Stress uses 750 ms, 0.12 extra spread, 0.12 slippage each way and 1.00 USD commission. The programmed risk calculation cannot guarantee a maximum loss in a gap. Past dates may have been inspected for related research. These results cannot establish a funding pass.""",False)
dest.write_text(json.dumps(dict(nbformat=4,nbformat_minor=5,metadata={'kernelspec':dict(display_name='Python 3',language='python',name='python3'),'colab':{'name':dest.name,'provenance':[]}},cells=[dict(cell,id=cell['metadata']['id']) for cell in cells]),ensure_ascii=False,indent=1),encoding='utf-8')
print(dest,dest.stat().st_size)

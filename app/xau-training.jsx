'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const variants = {
  specialist: 'L4 specialist', blind: 'Without templates', baseline: 'Current rules',
  g4: 'Original L4', strict: 'Strict score', ungated: 'Without score filter'
};
const money = x => Number.isFinite(x) ? x.toFixed(2) : '—';
const band = z => z ? money(z.low) + ' – ' + money(z.high) : '—';
const date = t => t ? new Date((t+19800)*1000).toISOString().slice(5,16).replace('T',' ') : '—';
const label = e => '#' + e.id + ' · ' + e.anchor.slice(5) + ' · ' + e.side;
const purple = '#a34ed0', blue = '#3584ed';

function Candles({ row, model, mode }) {
  const minute = mode === '1m';
  const bars = minute ? row.plot.one : row.plot.five.filter(b => mode !== 'Before' || b[0] < row.test);
  if (!bars.length) return <p>No bars in this excerpt.</p>;
  const start = bars[0][0], step = minute ? 60 : 300;
  const before = mode === 'Before';
  const selected = before ? model.shape : model.chosen ?? model.shape;
  const values = bars.flatMap(b => [b[2], b[3]]);
  if (!minute) values.push(row.low, row.high);
  if (selected && !minute) values.push(selected.low, selected.high);
  const min = Math.min(...values), max = Math.max(...values);
  const dx = 606 / bars.length;
  const x = i => 10 + (i+.5)*dx;
  const y = p => 23 + (max-p)*170 / Math.max(.01, max-min);
  const width = Math.min(14, dx*.65);
  const range = (z,t,color,ref) => {
    if (!z || z.high<min || z.low>max) return null;
    const i = bars.findIndex(b=>b[0]>=t);
    if (i<0) return null;
    const top = y(Math.min(max,z.high)), bottom = y(Math.max(min,z.low));
    return <rect x={x(i)-dx/2} y={top} width={616-x(i)+dx/2} height={Math.max(1,bottom-top)}
      fill={color} fillOpacity={ref ? .16 : .045} stroke={color} strokeWidth={ref?1.4:2}
      strokeDasharray={ref?undefined:'6 4'}/>;
  };
  const focus = minute ? row.taught.clock-60 : row.test;
  const marker = i => <path d={'M'+x(i)+' 6l-5 7h10Z'} fill="currentColor"/>;
  return <svg className="bot-replay-chart" viewBox="0 0 690 224" role="img"
    aria-label={mode + ' candles for ' + label(row) + '. Journal in purple, model in blue. Times in India.'}>
    {[0,1,2,3,4].map(i=>{
      const p = max-i*(max-min)/4;
      return <g key={i}>
        <path d={'M10 '+y(p)+'h606'} stroke="var(--aurum-line)"/>
        <text x="682" y={y(p)+4} textAnchor="end">{money(p)}</text>
      </g>;
    })}
    {range(row,row.pivot,purple,true)}
    {range(selected,selected?.time,blue,false)}
    {bars.map(([t,o,h,l,c],i)=>{
      const color=c>=o?'var(--gain)':'var(--loss)';
      const gap=i>0 && bars[i-1][0]+step!==t;
      return <g key={t}>
        <title>{date(t)} IST · O {money(o)} H {money(h)} L {money(l)} C {money(c)}</title>
        {gap && <path d={'M'+(x(i)-dx/2)+' 14v186'} stroke="currentColor" opacity=".5" strokeDasharray="2 4"/>}
        {t===focus && marker(i)}
        <path d={'M'+x(i)+' '+y(h)+'V'+y(l)} stroke={color} strokeWidth="1.25"/>
        <rect x={x(i)-width/2} y={y(Math.max(o,c))} width={width} height={Math.max(1,Math.abs(y(c)-y(o)))} fill={color}/>
        {minute && t+60===model.confirmed && <circle cx={x(i)} cy={y(c)} r="5" fill="none" stroke={blue} strokeWidth="2"/>}
      </g>;
    })}
    <text x="10" y="215">{date(start)}</text>
    <text x="616" y="215" textAnchor="end">{date(bars.at(-1)[0])} IST</text>
  </svg>;
}

export function TrainingReplay() {
  const [archive,setArchive] = useState(null);
  const [name,setName] = useState('specialist');
  const [mode,setMode] = useState('5m');
  const [index,setIndex] = useState(0);
  const [scope,setScope] = useState('eligible');
  useEffect(()=>{
    const controller = new AbortController();
    fetch('/api/xau-bot?replay=1',{signal:controller.signal,cache:'no-store'})
      .then(r=>r.ok?r.json():null)
      .then(data=>{if(!controller.signal.aborted) setArchive(data?.cases?.length?data:false);})
      .catch(()=>{if(!controller.signal.aborted) setArchive(false);});
    return ()=>controller.abort();
  },[]);
  if (!archive) return <p role="status">{archive===false?'Training replay is unavailable.':'Reading historical examples…'}</p>;
  const rows = archive.cases.filter(e=>scope==='all' || (scope==='eligible'
    ? e.primary && e.zoneLabel===1 && e.reference.eligible
    : scope==='audit'?e.kind==='audit':scope==='negative'?e.zoneLabel===0:e.primary && ['drawing','chart test'].includes(e.kind)));
  const e = rows[index], m = e.models[name], totals = archive.counts[name], p = m.position;
  const run = archive.runs.find(r=>r.name===name);
  const selected = mode!=='Before' && m.chosen;
  return <section className="bot-replay">
    <div className="bot-pair">
      <select aria-label="Replay model" value={name} onChange={evt=>setName(evt.target.value)}>
        {Object.entries(variants).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
      <small>Historical study only · Paper bot unchanged</small>
    </div>
    <div className="bot-training">
      <span><b>{totals.bands} / {totals.total}</b>Reference zones</span>
      <span><b>{totals.signals} / {totals.eligible}</b>Correct 1m signals</span>
      <span><b>{totals.entries} / {totals.eligible}</b>Matching entries</span>
    </div>
    <div className="bot-case-picker">
      <select aria-label="Case group" value={scope} onChange={evt=>{setIndex(0);setScope(evt.target.value);}}>
        <option value="eligible">Eligible entries</option><option value="marked">Marked zones</option>
        <option value="audit">October audit</option><option value="negative">Avoid</option><option value="all">All cases</option>
      </select>
      <button type="button" aria-label="Previous example" disabled={index===0} onClick={()=>setIndex(index-1)}><ChevronLeft size={16}/></button>
      <select aria-label="Chart example" value={index} onChange={evt=>setIndex(Number(evt.target.value))}>
        {rows.map((r,i)=><option key={r.id} value={i}>{label(r)}</option>)}
      </select>
      <button type="button" aria-label="Next example" disabled={index===rows.length-1} onClick={()=>setIndex(index+1)}><ChevronRight size={16}/></button>
    </div>
    <div className="bot-pair bot-status">
      <b>{e.side==='long'?'Long · Demand':'Short · Supply'} · {e.kind} · {e.event}</b>
      <div className="bot-frames">{['Before','5m','1m'].map(f=>
        <button type="button" key={f} aria-pressed={mode===f} onClick={()=>setMode(f)}>{f}</button>)}</div>
    </div>
    <Candles row={e} model={m} mode={mode}/>
    <div className="bot-replay-key">
      <span><i/>Reference · {band(e)} · {date(e.pivot)}</span>
      <span><i/>{selected?'Chosen':'At source'} · {band(selected||m.shape)} · {date((selected||m.shape)?.time)}</span>
    </div>
    <p><b>{m.shape? (m.iou*100).toFixed(1)+'% overlap at source':'Source missing'}</b>
      {mode==='Before'?' · Only candles before the return are visible.':mode==='5m'?
        ' · Triangle marks the test. Dotted dividers show time gaps.':' · Triangle marks the reference close. Blue ring marks the model close when visible.'}</p>
    {mode!=='Before' && <>
      {m.audit && <p className="bot-audit">
        <strong className={m.audit.passed===null?'':m.audit.passed?'bot-green':'bot-red'}>
          {m.audit.passed===null?'Review only':m.audit.passed?'Audit passed':'Audit failed'}
        </strong> · {m.audit.reason}. Original result · {e.taught.outcome || 'unverified'}.
      </p>}
      <p><b>{m.matchedEntry?'Entry matched':m.matchedSignal?'Signal matched':m.decision}</b>
        {m.execution && m.decision!==m.execution?' · '+m.execution:m.matchedSignal && !p?' · '+m.decision:''}</p>
      <table className="bot-zones">
        <thead><tr><th>Plan</th><th>Signal IST</th><th>Entry</th><th>SL</th><th>TP</th></tr></thead>
        <tbody>
          <tr><td>{m.audit?'Original':'Reference'}</td><td>{date(e.taught.clock).slice(-5)}</td><td>{money(e.entry)}</td><td>{money(e.sl)}</td><td>{money(e.tp)}</td></tr>
          <tr><td>Model</td><td>{date(m.confirmed).slice(-5)}</td><td>{money(p?.entry)}</td><td>{money(p?.sl)}</td><td>{money(p?.tp)}</td></tr>
        </tbody>
      </table>
      <p>{e.taught.trigger}. {e.taught.quote && <>Archived fill {money(e.taught.price)}. </>}
        {e.reference.reason}.{e.stopSource==='assumed'?' Reference stop assumed.':''}</p>
      <p><b>Journal</b> · {e.lesson}</p>
      {m.first && <p><b>Scanner</b> · {m.first}</p>}
    </>}
    <details className="bot-study"><summary>How to read this study</summary>
      <p>Zone agreement requires the original pivot, side, same visit type and at least 90% price overlap. The 23 bands include 17 drawings and 6 chart tests. The model can store a band and select another one.</p>
      <p>Signals count the correct zone, test and confirmation minute on eligible cases. An entry also requires a simulated fill. Stops and targets can differ. Each window starts independently with the test time supplied. Results measure imitation. They give no estimate of win rate.</p>
      <p>Compare the specialist with templates removed to check how much the drawings help. A dash means the value is unavailable. Duplicates and alternative readings are available under All cases.</p>
      {run && <p>Separate simulation across {run.dates} reserved days at two seconds of delay · {run.n} verified and {run.unknown} unresolved · {money(run.netR)}R · {money(run.usd)} USD before fees.</p>}
    </details>
  </section>;
}

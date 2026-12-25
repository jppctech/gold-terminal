'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, BellPlus, ChartNoAxesColumn, ChevronDown, Clock3, Layers, Scan, SlidersHorizontal, X } from 'lucide-react';
import { activeFlow, analyzeFlow, flowSettings, studies } from '../lib/order-flow.mjs';
import { nextBucket } from '../lib/market.mjs';
import { WorkspaceDialog } from './market-workspace';

const icons = [ChartNoAxesColumn, Clock3, Activity, Layers];
const number = n => Math.round(n).toLocaleString('en-US');
const sign = n => (n>0?'+':'')+number(n);
const asDate = t => new Date(t*1000).toISOString().slice(0,16);
const stamp = (t,zone) => new Date(t*1000).toLocaleString('en-GB',{timeZone:zone,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const basisLabel = data => data.basis==='bid'?'Bid ticks':data.basis==='real-m1'?'M1 volume estimate':'M1 tick estimate';
const levels = (area,fmt) => area ? fmt(area.low)+' – '+fmt(area.high) : 'Unavailable';

export function FlowSettings({config, initial, symbol, onClose, onApply, end}) {
  const [draft,setDraft]=useState(()=>{
    const seed = {...config};
    if(initial) seed[initial]=true;
    else if(!activeFlow(seed)) Object.assign(seed,{profile:true,tpo:true,delta:true,zones:true});
    return seed;
  });
  const update = patch=>setDraft(old=>({...old,...patch}));
  const fixed=draft.mode==='fixed';
  const bad=fixed && (!(draft.from>0) || !(draft.to>draft.from) || draft.to-draft.from>604800 || draft.to>end);
  const changeMode=mode=>{
    const last=Math.floor(end/60)*60;
    update({mode,from:draft.from||last-6*3600,to:draft.to||last});
  };
  return <WorkspaceDialog title="Order flow" onClose={onClose} wide>
    <form className="flow-form" onSubmit={e=>{e.preventDefault();if(!bad)onApply(flowSettings(draft));}}>
      <div className="flow-intro"><b>{symbol}</b><span>MT5 · Settings for this chart</span></div>
      <div className="flow-studies">{studies.map(([key,title,description],i)=>{
        const Icon=icons[i];
        return <label key={key} className={draft[key]?'selected':''}>
          <Icon size={21}/><span><b>{title}</b><small>{description}</small></span>
          <input type="checkbox" checked={draft[key]} onChange={e=>update({[key]:e.target.checked})}/>
        </label>;
      })}</div>
      <div className="flow-fields">
        <label>Range<select value={draft.mode} onChange={e=>changeMode(e.target.value)}>
          <option value="session">Latest session</option><option value="previous">Previous session</option>
          <option value="visible">Visible range</option><option value="fixed">Fixed range</option></select></label>
        <label>Price per row<input type="number" min="0" max="100000000" step="any" placeholder="Auto" value={draft.width||''}
          onChange={e=>update({width:Number(e.target.value)})}/></label>
        <label>Value area<select value={draft.valueArea} onChange={e=>update({valueArea:Number(e.target.value)})}>
          {[68,70,80].map(p=><option key={p} value={p}>{p}%</option>)}</select></label>
      </div>
      {fixed && <div className="flow-fields fixed">{['from','to'].map((key,i)=><label key={key}>{i?'End · UTC':'Start · UTC'}
        <input type="datetime-local" required max={asDate(end)} value={draft[key]?asDate(draft[key]):''}
          onChange={e=>update({[key]:Date.parse(e.target.value+'Z')/1000||null})}/></label>)}</div>}
      {bad && <span role="alert">Choose up to seven days ending by {asDate(end).replace('T',' ')} UTC.</span>}
      <div className="flow-options">
        {draft.profile && <label><input type="checkbox" checked={draft.nodes} onChange={e=>update({nodes:e.target.checked})}/>High & low activity nodes</label>}
        {draft.delta && <label><input type="checkbox" checked={draft.cumulative} onChange={e=>update({cumulative:e.target.checked})}/>Cumulative quote delta</label>}
        {draft.delta && <label><input type="checkbox" checked={draft.divergences} onChange={e=>update({divergences:e.target.checked})}/>30m divergences</label>}
      </div>
      <p className="flow-note">Sessions follow broker time. Visible and fixed ranges cover up to seven days. Row size rounds up to the instrument’s tick size and expands for wide ranges. XAUUSD quotes cannot identify executed buyers or sellers.</p>
      <div className="flow-actions"><button type="button" className="text-link" onClick={()=>onApply(flowSettings())}>Remove studies</button>
        <button className="action primary" disabled={bad} type="submit">Apply to chart</button></div>
    </form>
  </WorkspaceDialog>;
}

export function useOrderFlow({options,kind,frame,visible,cutoff,enabled}) {
  const config=useMemo(()=>flowSettings(options?.config,kind),[options?.config,kind]);
  const active=enabled && options && activeFlow(config);
  const custom=config.mode==='visible';
  const last=cutoff ? nextBucket(cutoff,frame) : null;
  const from=custom?visible?.from:config.mode==='fixed'?config.from:null;
  const to=custom&&visible?.to?nextBucket(visible.to,frame):config.mode==='fixed'?config.to:null;
  const end=last&&to?Math.min(last,to):last||to;
  const unsupported=['Renko','Kagi','Range','Line break','Point & figure'].includes(kind);
  const error=unsupported?'Switch to time-based candles for order flow.':
    custom&&!visible?'Waiting for the visible chart range…':
    from&&end && end-from>604800?'Zoom in to seven days or choose a session.':
    from && end && from>=end?'Range is outside this replay.':'';
  const params=new URLSearchParams({mode:config.mode,width:String(config.width),zones:config.zones?'1':'0'});
  if(from) params.set('start',String(from));
  if(end) params.set('end',String(end));
  if(options?.instrument) params.set('instrument',options.instrument);
  const key=active&&!error?params.toString():'';
  const [buffer,setBuffer]=useState({});
  const [retry,setRetry]=useState(0);
  const refresh=!cutoff && (config.mode==='session'||custom);
  useEffect(()=>{
    if(!key)return;
    const controller=new AbortController();
    let timer;
    const read=async()=>{
      try{
        const response=await fetch('/api/order-flow?'+key,{cache:'no-store',signal:controller.signal});
        const result=await response.json();
        if(!response.ok)throw Error(result.error||'Profile unavailable');
        if(!controller.signal.aborted)setBuffer({key,result});
      }catch(e){
        if(!controller.signal.aborted)setBuffer({key,error:e.message||'Profile unavailable'});
      }
      if(refresh && !controller.signal.aborted)timer=setTimeout(read,5000);
    };
    timer=setTimeout(read,custom?320:cutoff?120:30);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[key,refresh,retry,custom,Boolean(cutoff)]);
  const raw=buffer.key===key?buffer.result:null;
  const data=useMemo(()=>raw?analyzeFlow(raw,config):null,[raw,config]);
  return {active,config,data,error:error||(buffer.key===key&&buffer.error),retry:()=>{setBuffer({});setRetry(n=>n+1);}};
}

function FlowDetails({data,config,zone,close,options,fmt}) {
  const {volume,time,prev,events,ib}=data;
  const alert=price=>{close();options.alert(price);};
  return <WorkspaceDialog title="Order flow readings" onClose={close} wide>
    <section className="flow-readings">
      <b>{options.symbol} · {basisLabel(data)} · {fmt(data.width)} per row</b>
      <p>{stamp(data.start,zone)} – {stamp(data.end,zone)} · {zone}</p>
      <div className="flow-pairs">
        {config.profile&&volume&&<div><b>{data.basis==='real-m1'?'Volume profile':'Tick profile'}</b><span>POC {fmt(volume.poc)} · {number(data.rows[volume.peak].activity)} {data.basis==='real-m1'?'units':'updates'}</span>
          <span>{config.valueArea}% area {levels(volume,fmt)}</span></div>}
        {config.tpo&&<div><b>Time price opportunity</b><span>POC {fmt(time.poc)} · {data.rows[time.peak].tpo} half-hours</span>
          <span>{config.valueArea}% area {levels(time,fmt)}</span><span>Initial balance {levels(ib,fmt)}</span></div>}
        {config.delta&&<div><b>Quote delta</b><span>{data.net===null?'Unavailable without matched bid ticks':sign(data.net)+' net bid changes over this range'}</span>
          <span>Unchanged bids count as zero. The cumulative line restarts at the session open and after gaps.</span></div>}
        {config.zones&&<div><b>Previous value area</b><span>{levels(prev,fmt)}</span><span>Completed 30-minute rejections only</span></div>}
      </div>
      {config.delta && config.divergences && <><h3>Quote divergences · latest session</h3>
        <p>Two consecutive swing highs or lows moved opposite to cumulative quote delta. Times show when the next 30-minute candle closed. The comparison restarts after a gap.</p>
        {!data.signals.length && <p>No confirmed divergence in this range.</p>}
        {data.signals.map(s=><div className="flow-event" key={s.time+String(s.up)}>
          <b>{s.up?'Lower low, higher delta':'Higher high, lower delta'} · {fmt(s.price)}</b><span>{stamp(s.time,zone)}</span>
        </div>)}</>}
      {config.zones&&<><h3>Supply & demand reactions</h3>
        <p>Price opened inside the prior area, crossed an edge and closed back inside. Follow-through requires the next close beyond the rejection candle in the opposite direction. A close beyond the rejection extreme breaks the zone.</p>
        {!events.length&&<p>No completed rejections in this range.</p>}
        {[...events].reverse().map(e=><div key={e.time+String(e.lower)} className="flow-event">
          <span><b>{e.lower?'Demand':'Supply'} candidate · {fmt(e.edge)}</b><small>{stamp(e.time,zone)} · Extreme {fmt(e.extreme)}</small></span>
          <span>{e.broken?'Broken':e.follow===null?'Awaiting next close':e.follow?'Follow-through':'No follow-through'}{e.retest&&!e.broken?' · Retested':''}</span>
          {options.alert && !e.broken && <button type="button" className="text-link" onClick={()=>alert(e.edge)}><BellPlus size={16}/>Alert</button>}
        </div>)}</>}
      {data.gaps.length>0 && data.basis==='bid' && <p className="flow-warning">
        {data.gaps.length} unverified {data.gaps.length===1?'minute':'minutes'} excluded ({data.gaps.slice(0,4).map(t=>stamp(t,zone)).join(' · ')}{data.gaps.length>4?' …':''}).
        {' '}Affected delta candles and rejection signals are omitted. Profiles are partial.</p>}
      <p className="flow-note">{data.basis==='bid'?`Checked ${data.checked} completed minutes against MT5. The current minute can change.`:
        'MT5 minute estimate. Activity is spread over touched rows. Exact price visits and quote delta are unavailable.'} POC marks the busiest row. VAH and VAL bound its value area. Purple shows activity, teal shows time visits. Red and green tips show net quote direction.</p>
    </section>
  </WorkspaceDialog>;
}

export function FlowStrip({flow,options,zone,hover,onFit}){
  const [open,setOpen]=useState(false);
  const {config,data,error}=flow;
  const fmt=p=>p.toFixed(data.digits);
  const row=data&&hover?.price>0?data.rows.find(r=>hover.price>=r.low&&hover.price<r.high):null;
  const dominant=config.profile?data?.volume:config.tpo?data?.time:null;
  const last=data?.events.at(-1);
  return <>
    <div className="flow-strip">
      {options.edit&&<button title="Order flow settings" aria-label="Order flow settings" onClick={options.edit}><SlidersHorizontal size={15}/></button>}
      {!data?<button className="flow-summary" onClick={flow.retry} title={error||'Fetching MT5 history'}>{error||'Reading MT5 activity…'}{error?' · Retry':''}</button>:
        <button className="flow-summary" aria-label="View order flow readings" title="View order flow readings" onClick={()=>setOpen(true)}>
          <strong>{basisLabel(data)}</strong><ChevronDown size={14}/>
          {!!data.gaps.length&&data.basis==='bid'&&<span className="flow-warning">Partial · {data.gaps.length} {data.gaps.length===1?'gap':'gaps'}</span>}
          {config.mode!=='session'&&<em>{config.mode}</em>}
          {Number.isFinite(hover?.value)&&config.delta&&<span>{config.cumulative?'Cumulative':'Bar'} Δ <b>{sign(hover.value)}</b></span>}
          {row?<><span>{fmt(row.low)} · {number(row.activity)}</span>{config.tpo&&<span>{row.tpo} TPO</span>}
            {config.delta&&data.net!==null&&<span>Row Δ {sign(row.net)}</span>}</>:
            <>{dominant&&<span>POC <b>{fmt(dominant.poc)}</b></span>}
              {config.tpo&&config.profile&&<span>TPO <b>{fmt(data.time.poc)}</b></span>}
              {config.delta&&<span>Quote Δ <b>{data.net===null?'Unavailable':sign(data.net)}</b></span>}
              {config.zones&&<span className="flow-latest">{!data.prev?'Prior area unavailable':last?`${last.lower?'Demand':'Supply'} ${fmt(last.edge)} · ${last.broken?'Broken':last.follow?'Follow-through':last.follow===false?'No follow-through':'Pending'}`:'No rejection'}</span>}</>}
        </button>}
      {options.edit && data && config.mode!=='visible' && <button aria-label="Fit profile range" title="Fit profile range" onClick={onFit}><Scan size={15}/></button>}
      {options.clear&&<button aria-label="Remove order flow" onClick={options.clear}><X size={15}/></button>}
    </div>
    {open&&data&&<FlowDetails {...{data,config,zone,options,fmt}} close={()=>setOpen(false)}/>}
  </>;
}

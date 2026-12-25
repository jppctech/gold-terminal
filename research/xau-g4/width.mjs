// Exploratory width estimator. Train on human bands only. The source is
// given for this test. No visit, P&L or time-of-day enters a prediction.
import { readFileSync, writeFileSync } from 'node:fs';
import { matchZone } from '../../lib/xau-policy.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const median = xs => xs.slice().sort((a,b)=>a-b)[xs.length>>1];

export function describeSource(side, t, bars) {
  const before = bars.filter(b=>b[0]<=t+600).slice(-9);
  const i = before.findIndex(b=>b[0]===t);
  if(i<2 || i!==before.length-3 || before.slice(-5).some((b,j)=>b[0]!==t+(j-2)*300))
    throw Error('Need a pivot and two adjacent closed candles on both sides');
  const [,o,h,l,c] = before[i], s = side==='long'?1:-1, outer=s===1?l:h;
  const span=h-l, typical=median(before.map(b=>b[2]-b[3]));
  if(!(typical>0 && span>0)) throw Error('No measurable range');
  const wick = Math.min(s*(o-outer),s*(c-outer));
  return {side,time:t,outer,span,wick,formed:t+900,
    x:[Math.log(span/typical),wick/span,Math.abs(c-o)/span,s*(c-o)/span,
      Math.asinh(s*(before[i+2][4]-outer)/typical)]};
}

// Fit the fraction of the source candle the user usually includes for
// similar swing sizes. Reflect supply and demand onto a common axis.
export function estimate(source,fit) {
  const {side,time,outer,span,formed,x}=source;
  const neighbors=fit.map(({x:v,fraction})=>{
    const d=x.reduce((sum,f,i)=>sum+(f-v[i])**2*(i===0?4:1),0);
    return {d,fraction,weight:1/(.1+d)};
  }).sort((a,b)=>a.d-b.d).slice(0,5);
  if(!neighbors.length) throw Error('No training examples');
  let left=neighbors.reduce((s,r)=>s+r.weight,0)/2;
  const {fraction}=neighbors.sort((a,b)=>a.fraction-b.fraction).find(n=>(left-=n.weight)<=0);
  const edge=+(outer+(side==='long'?1:-1)*fraction*span).toFixed(2);
  return {side,time,formed,low:Math.min(outer,edge),high:Math.max(outer,edge)};
}

export function study(reviews) {
  const examples=reviews.filter(e=>e.primary&&['drawing','chart test'].includes(e.kind)).map(e=>{
    const source=describeSource(e.side,e.source.time,e.plot.five);
    const dates=[e.origin.slice(0,10),e.anchor.slice(0,10)];
    return {e,source,dates,label:{x:source.x,fraction:(e.high-e.low)/source.span}};
  });
  const drawings=examples.filter(o=>o.e.kind==='drawing');
  const rows=examples.map(({e,source,dates})=>{
    const fit=drawings.filter(r=>r.dates.every(d=>!dates.includes(d)));
    const width=estimate(source,fit.map(r=>r.label));
    const expected={...e,time:e.source.time};
    assert(source.formed<=e.testBar.time);
    const score=z=>matchZone(z,expected,e.testBar);
    const full={...width,low:e.source.low,high:e.source.high};
    const wick={...full,...(e.side==='long'?{high:full.low+source.wick}:{low:full.high-source.wick})};
    return {id:e.id,kind:e.kind,train:fit.map(r=>r.e.id),width,
      prediction:score(width),wick:score(wick),full:score(full)};
  });
  return {fit:drawings.map(r=>r.label),rows};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const file=f=>new URL(f,import.meta.url);
  const {reviews,modelId}=JSON.parse(readFileSync(file('refit-replay.json')));
  const {fit,rows}=study(reviews);
  for(const kind of ['drawing','chart test']) {
    const set=rows.filter(r=>r.kind===kind);
    for(const k of ['wick','full','prediction']) console.log(kind,k,set.filter(r=>r[k].pass).length,set.length,
      'mean IoU',(set.reduce((s,r)=>s+r[k].iou,0)/set.length).toFixed(3));
  }
  writeFileSync(file('width-study.json'),JSON.stringify({modelId,fit,rows},null,2)+'\n');
}

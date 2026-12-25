// A conditional choice model. Give one vote per origin, then compare
// widths at that origin. The retained R8 box also competes with new widths.
import {overlap} from '../refinement/engine.mjs';
import {same} from '../structure8/rank.mjs';
import {get} from './io.mjs';

const clip=v=>Math.max(-4,Math.min(4,v));
function vec(items){
  if(!items.every(Number.isFinite))throw Error('Invalid structural feature');
  return items.map(x=>Math.round(clip(x)*1e5)/1e5);
}
const dir=z=>z.side==='long'?1:-1;
const far=(b,d)=>d===1?b.low:-b.high,near=(b,d)=>d===1?b.high:-b.low;
const span=b=>b.high-b.low;
const avg=a=>a.reduce((v,x)=>v+x,0)/Math.max(1,a.length);
const best=(a,fn)=>a.reduce((x,v)=>!x||fn(v)>fn(x)?v:x,null);
const sim=(a,b)=>a&&b?overlap(a,b):0;
const dot=(a,b)=>a.reduce((v,x,j)=>v+x*b[j],0);
const unique=(a,b)=>a.low===b.low&&a.high===b.high;
const simple=z=>['Wick','Full','Full candle','Outer half','Mid'].includes(z?.variant);
const cross=(x,y)=>x.flatMap(v=>y.map(w=>v*w));
function context(z,h){
  const k=h.findLastIndex(b=>b.time===z.time);
  if(k<0||k>h.length-4)return null;
  const d=dir(z),a=h[k],u=z.range,p=far(a,d),n=h[k+1];
  const rest=h.slice(k+1,-1),left=h.slice(Math.max(k-9,0),k);
  if(left.length===0||!(span(a)>0&&u>0))return null;
  const right=rest.slice(0,6),pleft=Math.max(...left.map(v=>near(v,d)));
  const low=v=>far(v,d),high=v=>near(v,d);
  const move=right.map(v=>(v.close*d-p)/u);
  const ceiling=Math.max(...right.map(high)),peak=Math.max(...rest.map(high));
  const swing=xs=>Math.min(...xs.map(low));
  const first=rest.findIndex(b=>low(b)>high(a));
  const launch=move.findIndex(q=>q>span(a)/u+1);
  const retest=h.at(-1);
  const defended=rest.filter(b=>low(b)<p&&b.close*d>p);
  const early=Math.min(...right.map(low)),local=left.slice(-3);
  const leg=(ceiling-p)/u,tail=(Math.min(d*a.open,d*a.close)-p)/span(a);
  const diff=(low(retest)-p)/u;
  const range=span(a)/u,expansion=span(n)/u;
  const path=vec([
    (swing(local)-p)/u,(swing(left)-p)/u,(early-p)/u,
    +(swing(local)>=p&&early>=p),+(swing(left)>=p&&early>=p),
    +(early>p),+(swing(left)>p),+(ceiling>pleft),+(peak>pleft),
    (ceiling-pleft)/u,(peak-pleft)/u,leg,avg(move),Math.min(...move),
    first<0?0:1/(first+1),launch<0?0:1/(launch+1),
    Math.log1p(leg>0?leg:0),Math.log1p(rest.length),Math.log1p((peak-p)>0?(peak-p)/u:0),
    right.filter(b=>low(b)>high(a)).length/6,
    +!defended.length,Math.log1p(defended.length),
    avg(rest.map(b=>+(low(b)>high(a)))),avg(rest.map(b=>+(low(b)<p))),
    Math.abs(diff),diff,Math.abs(low(retest)-high(a))/u,
    +(low(retest)<=high(a)&&low(retest)>=p),range,tail,expansion,
    Math.abs(d*(n.close-a.open))/u, +(d*(n.close-n.open)>0&&d*(a.close-a.open)<0),
    (high(n)-high(a))/u,Math.abs(low(n)-p)/u,+(range<1&&expansion>1),
    (avg(left.map(b=>b.close*d))-p)/u,Math.abs(swing(local)-p)/u,
    Math.log1p(rest.filter(b=>low(b)<=high(a)).length),
    Math.log1p(rest.filter(b=>d*b.close<p).length)
  ]);
  return {d,p,a,n,u,rest,local,right,retest,range,tail,path};
}
function boundaries(hit,c,prior){
  const {d,p,a,u,local,right,range,tail,retest,n}=c;
  const {time:source,side,formed}=hit.origin;
  const sameBase=prior&&prior.source===source&&prior.side===side;
  const boxes=hit.bands.map(band=>({band,z:{source,side,formed,low:band.low,high:band.high,variant:band.variant}}));
  if(sameBase&&!boxes.some(v=>unique(v.z,prior)))boxes.push({z:prior});
  const neighbours=local.concat([a],right.slice(0,2));
  const bodies=neighbours.map(b=>Math.min(d*b.open,d*b.close));
  const peak=Math.max(...right.slice(0,2).map(v=>d*v.close));
  return boxes.map(v=>{
    const {z}=v,hi=near(z,d),lo=far(z,d),width=span(z)/u;
    const wick=+(Math.abs(hi-Math.min(a.open*d,a.close*d))<.006&&Math.abs(lo-p)<.006);
    const full=+(Math.abs(hi-near(a,d))<.006&&Math.abs(lo-p)<.006);
    const ext=(p-lo)/u,loc=(hi-p)/span(a);
    const agreement=+!!sameBase*sim(z,prior),old=+!!(sameBase&&unique(z,prior));
    const depth=(hi-far(retest,d))/u;
    const flags=[full,wick,+(ext>.01),+(loc>1.01),+(loc>.35&&loc<.65&&!wick)];
    const aligned=(xs,y)=>xs.reduce((s,x)=>s+Math.exp(-5*Math.abs(x-y)/u),0);
    const w=vec([...flags,loc,loc*loc,width,width*width,ext,Math.abs(ext),Math.abs(width-.8),
      Math.abs(loc-.5),Math.abs(width-1.2),Math.abs(width-.5),Math.log(1+width),
      (peak-hi)/u,(far(n,d)-hi)/u,Math.abs(far(n,d)-hi)/u,
      aligned(bodies,hi),aligned(neighbours.map(o=>far(o,d)),lo),aligned(neighbours.map(o=>near(o,d)),hi),
      depth,Math.abs(depth),+(depth>=0&&depth<width),Math.abs(retest.close*d-hi)/u,
      +(retest.close*d>=hi),+(retest.close*d>=lo),
      ...cross([full,wick,loc,ext],[range,tail,tail*range,Math.abs(a.close-a.open)/u,
        Math.abs(far(n,d)-p)/u,(n.close-n.open)*d/u,span(n)/u,+(far(n,d)<p),+(range>1.3),+(tail>.35)])]);
    const features=vec([...w,old,agreement,+(!simple(prior)&&!!old),
      ...cross([old,agreement],[range,tail,full,wick,Math.abs(loc-.5),ext])]);
    return {...v,old,w,features};
  });
}
export function choices(hits,prior,h){
  const out=[];
  for(const hit of hits){
    const z=hit.origin,c=context(z,h);
    if(!c)continue;
    const {p,d,a,u,path}=c;
    const incumbent=same({source:z.time,side:z.side},prior);
    const rivals=hits.filter(o=>o!==hit&&o.origin.side===z.side&&Math.abs(z.time-o.origin.time)<=1200);
    const tips=rivals.map(r=>h.findLast(v=>v.time===r.origin.time)).filter(Boolean).map(b=>far(b,d));
    const local=Math.min(...tips,p);
    const base=hit.x;
    const geometry=vec([...base,...path,...[+(p===local),(p-local)/u,tips.length,
      tips.filter(q=>q>p).length,avg(tips.map(q=>Math.abs(q-p)/u)),
      +!!z.defended,+(z.origin==='swing'&&z.paired),Math.abs(span(a)/u-1)]]);
    const old=+incumbent,struct=+!!(prior&&!simple(prior));
    const other=prior&&prior.side===z.side;
    const dx=other?(p-far(prior,d))/u:0,steps=other?(z.time-prior.source)/300:0;
    const against=vec([...geometry,old,old*struct,+!!other,
      dx,Math.abs(dx),+!!(other&&dx<0),+!!(other&&dx>0),Math.sign(steps),Math.log1p(Math.abs(steps)),
      +!!(other&&Math.abs(steps)===1),+!!(other&&Math.abs(steps)<=3),
      ...cross([old],[path[3],path[5],path[7],path[14],path[23],path[24],base[0],base[1],base[6],base[11]])]);
    const options=boundaries(hit,c,prior);
    out.push({hit,incumbent,geometry,against,options});
  }
  return out;
}
export function compile(weights=get('gpu.json'),meta=get('meta.json')){
  if(meta.sha!==weights.sha)throw Error('Training payload mismatch');
  return function scores(rows,fold,index){
    const f=meta.folds.indexOf(fold);
    if(f<0)throw Error('Unknown training mask');
    const value=(name,x)=>{
      const w=weights[name][f][index];
      if(w.length!==x.length)throw Error('Feature dimension mismatch');
      const score=dot(w,x);
      if(!Number.isFinite(score))throw Error('Invalid preference');
      return score;
    };
    return rows.map(r=>({...r,base:value('source',r.geometry),vs:value('compete',r.against),
      options:r.options.map(o=>({...o,plain:value('shape',o.w),edge:value('width',o.features)}))}));
  };
}
export function select(rows,prior,policy){
  if(!prior||!rows.length)return {z:prior,why:'No rival'};
  const {blend,lead,edgeLead}=policy;
  const f=r=>r.vs*blend+(1-blend)*r.base;
  const incumbent=rows.find(r=>r.incumbent);
  const winner=best(rows,f);
  const second=best(rows.filter(r=>r!==winner),f);
  const gain=f(winner)-f(incumbent??second??winner);
  const supported=winner.hit.origin.side===prior.side&&!winner.hit.origin.broken;
  // Preserve structure when a rival carries little independent evidence.
  const swap=supported&&!winner.incumbent&&gain>=lead+(simple(prior)?0:1)+(!incumbent?1:0);
  const chosen=swap?winner:incumbent;
  if(!chosen)return {z:prior,why:'Insufficient source evidence',gain};
  const edge=o=>o.edge*blend+o.plain*(1-blend);
  const preferred=best(chosen.options,edge);
  const previous=chosen.options.find(o=>o.old);
  const lift=previous?edge(preferred)-edge(previous):null;
  if(!swap&&(preferred.old||!previous||lift<edgeLead+(simple(prior)?0:1)))
    return {z:prior,why:'Retained',gain,lift};
  if(!preferred.band)throw Error('Invalid challenger');
  return {hit:chosen.hit,band:preferred.band,z:preferred.z,why:swap?'Candle':'Width',gain,lift};
}

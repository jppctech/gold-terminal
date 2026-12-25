import { DatabaseSync } from 'node:sqlite';
import { readFileSync,writeFileSync } from 'node:fs';
import { gzipSync,gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { clock, epoch, stamp } from '../xau-coach/tape.mjs';
import { lessons } from '../xau-coach/lessons.mjs';
import { inferZone, advanceStructure, signFor } from '../../lib/xau-zones.mjs';
import { sourceShape } from '../../lib/xau-coach.mjs';
import { createBotState, canEnter } from '../../lib/xau-zone-bot.mjs';
import { schema, sourceVector, alternatives, reactionVector, bufferVector, objectiveVector, overlap, eventAt } from '../../lib/xau-policy.mjs';
const file=f=>new URL(f,import.meta.url);
const read=f=>readFileSync(file(f));
const save=(f,v)=>writeFileSync(file(f),JSON.stringify(v,null,2)+'\n');
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const sql=db.prepare('SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame=? AND time BETWEEN ? AND ? ORDER BY time');
function bars(a,b,frame='5m') {
  return sql.all(frame,clock.toStored(a),clock.toStored(b)).map(r=>({...r,time:clock.toUtc(r.time)}));
}
const mid=hist=>hist.map(b=>b.high-b.low).sort((a,b)=>a-b)[hist.length>>1]||1;
const data=Object.fromEntries(Object.entries(schema).map(([key,keys])=>[key,{keys,fit:[],validation:[],review:[]}]));
const counts={};
let seed=11128;
function add(head,part,x,y,w=1) {
  if(x==null) return;
  assert(x.length===schema[head].length && x.every(Number.isFinite) && Number.isFinite(y) && w>0,head+' input');
  const rows=data[head][part], key=head+'-'+part;
  counts[key]=(counts[key]||0)+1;
  // Equal inclusion probability within each chronological partition.
  const limit=part==='fit'?18000:part==='validation'?4500:Infinity;
  const index=rows.length<limit?rows.length:Math.floor(((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32)*counts[key]);
  if(index<limit) rows[index]=[y,w,...x.map(i=>+i.toFixed(4))];
}
const tape=read('../xau-coach/features.json.gz');
const meta=JSON.parse(read('../xau-coach/training-set.json'));
assert.equal(createHash('sha256').update(tape).digest('hex'),meta.digest);
const history=JSON.parse(gunzipSync(tape));
// Chronological verified outcomes from the historical bid/ask simulation.
for(const split of ['fit','validation']) {
  assert.deepEqual(history.entry.keys,schema.entry);
  for(const [y,w,...x] of history.entry[split]) add('entry',split,x,y,w);
}
function context(z,b) {
  const s=signFor(z.side), tip=s===1?b.low:b.high, r=b.high-b.low||1;
  return {zone:z,bar:b,extreme:tip,swept:eventAt(z,b)==='sweep',
    recovery:s*(b.close-tip)/r,wick:(Math.min(b.open*s,b.close*s)-tip*s)/r};
}
// All training windows live entirely inside their split. Future prices appear
// only in labels. Never call an unvisited zone a loss.
for (const [part,start,end] of [['fit','2023-01-01','2026-05-30'],['validation','2026-06-01','2026-07-31']]) {
  const rows=bars(epoch(start+' 00:00'),epoch(end+' 23:55'));
  const state=createBotState();
  for(let i=0;i<rows.length-60;i++) {
    const b=rows[i];
    advanceStructure(state,b);
    if(state.fives.length<20 || rows[i+60].time!==b.time+18000) continue;
    const hist=state.fives;
    for(const side of ['long','short']) {
      const s=signFor(side);
      const z=inferZone(hist,side,mid(hist),true);
      if(!z) continue;
      const options=alternatives(z,hist);
      // One random edge per source avoids over-weighting dense clusters.
      const band=options[(i*7919)%options.length];
      if(!band) continue;
      const unit=z.range, edge=s===1?band.high:band.low, far=s===1?band.low:band.high;
      const move=s*(b.close-edge)/unit;
      let left=move>1, j=i+1;
      for(;j<=i+36;j++) {
        const cur=rows[j];
        if(left && eventAt(band,cur)!=='miss') break;
        if(s*(cur.close-far)<0) break;
        if(s*(cur.close-edge)>unit) left=true;
      }
      if(!left || j>i+36 || eventAt(band,rows[j])==='miss') continue;
      const test=context(band,rows[j]);
      const path=rows.slice(j+1,j+13);
      const resolved=path.find(o=>Math.abs(o.close-test.bar.close)>1.5*unit);
      if(!resolved) continue;
      const held=Number(s*(resolved.close-test.bar.close)>0);
      const valid=Number(s*(test.bar.close-far)>=0);
      add('edge',part,sourceVector(band,hist,state.sessions),held*valid);
      band.tests=1;
      band.departure=Math.max(0,...rows.slice(i,j).map(o=>s*(o.close-edge)/unit));
      test.session=state.sessions.some(a=>a.start<=band.time && a.end>band.time && a.from===a.start && (s===1?a.low:a.high)===far);
      const x=reactionVector(test,rows.slice(j-19,j+1));
      add('quality',part,x,held);
      add('reject',part,x,valid*held);
      // A structural obstacle holds through the next move away. The target
      // vector is sampled before the return, without the eventual test.
      const intact=path.every(o=>s*(o.close-far)>=0);
      add('target',part,objectiveVector({...band,tests:0,departure:Math.max(0,move)},b.close,b.time+300,state.sessions),Number(intact && held));
    }
  }
  console.log(part,rows.length,counts);
}
const {manifest}=await lessons();
function csv(f) {
  const [header,...rows]=read('../xau-trade-journal/'+f+'.csv').toString().trim().split(/\r?\n/);
  return rows.map(line=>Object.fromEntries(header.split(',').map((k,i)=>[k,line.split(',')[i]])));
}
const drawings={
  1:[3660.02,3664.05,3645.82],2:[3709.60,3713.51,3661.50],3:[3694.27,3700.04,3670.05],
  4:[3616.06,3612.97,3649.81],5:[null,3696.40,3670.60],6:[3710.58,3714.03,3683.59],
  7:[3654.54,3651.23,null],9:[3728,3735.21,3692.51],10:[null,null,3765.30],
  11:[3758.12,3752.94,null],12:[3784.13,3789.99,3756.69],13:[3761.59,3755.54,3787.67]
};
const quotes={};
for(const batch of ['14-27','28-36']) {
  for(const r of csv(batch+'-levels')) drawings[r.trade]=[+r.drawn_entry,+r.stop,+r.target];
  for(const r of csv(batch+'-replay')) if(r.variant==='primary') quotes[r.trade]=[+r.entry,r.entry_quote_IST,r.first_barrier];
}
for(const r of csv('chart-test/levels')) if(r.id!=='02B') {
  const n=36+Number(r.id);
  quotes[n]=[+r.entry,r.quote_time,r.first_level];
  drawings[n]=[null,+r.sl,+r.tp];
}
// Historical exceptions use their own clocks, never the paper fill path.
const exceptions=[
  ['2026-12-18 17:45','2026-12-18 23:55',3659.68,3660.01,'First red minute after failed recovery',3660.01],
  ['2026-12-18 02:05','2026-12-18 07:15',3709.61,3712.49,'First return to the weaker rally',null],
  ['2026-12-16 08:35','2026-12-17 18:35',3688.41,3694.54,'Red close back below resistance',3694.30]
];
for(const [i,[origin,anchor,low,high,trigger,line]] of exceptions.entries()) {
  const after=epoch(anchor)+(i===1?0:300);
  const r=bars(after,after+600,'1m').find(b=>i===1 ? b.high>=low && b.low<=high : b.close<b.open && (!i || b.close<line));
  const known=r && r.time+(i===1?0:60);
  Object.assign(manifest[i],{origin,anchor,low,high,side:'short',trigger,line,zoneLabel:1,weight:1,
    confirmed:known?stamp(known):null,inHours:known?canEnter(known):null,
    use:i===1?'First touch minute only. Stated buffer 2–3 differs from drawing.':'Reconstructed clock. Fill unverified.'});
}
const cases=[];
const trained=new Set();
for(const e of manifest) {
  const n=parseInt(e.id), isAudit=!n, a=epoch(e.anchor), t=epoch(e.origin);
  const primary=!isAudit && !/comparison|near miss|Monday|later|if 5m|line only/.test(e.id);
  const drawn=!!e.image?.purple || n===2;
  const kind=e.line?'line':drawn?'drawing':n>=37?'chart test':isAudit?'audit':'inferred';
  const hist=bars(t-17*300,t+600);
  const src=hist.find(b=>b.time===t);
  const z={time:t,side:e.side,low:e.low,high:e.high,range:mid(hist),sourceShape:sourceShape(e.side,src,hist.filter(b=>b.time<t))};
  const view=bars(a-19*300,a);
  const test=context(z,view.at(-1));
  const s=signFor(e.side), near=s===1?e.high:e.low, far=s===1?e.low:e.high;
  const event=eventAt(z,test.bar);
  const [entry,sl,tp]=drawings[n]??[null,e.stop??null,e.target??null];
  const key=e.side+'-'+t;
  const row={...e,primary,kind,event,entry,sl,tp,quoteEvidence:primary?quotes[n]:null,
    stopSource:n>=37?'assumed':sl?'drawing':'unknown',testBar:test.bar,
    objective:e.id==='08B'?3675.51:tp,source:src,labels:[]};
  cases.push(row);
  if(primary && !trained.has(key) && t+900<=a) {
    trained.add(key);
    const seedZone=inferZone(hist,e.side,z.range,true);
    if(seedZone?.time===t) {
      const options=alternatives(seedZone,hist);
      for(const alt of options) {
        const iou=overlap(alt,z);
        if(iou>=0.9 || iou<0.65) add('edge','review',sourceVector(alt,hist),Number(iou>=0.9),iou>=0.9?2:0.45);
      }
    }
    add('edge','review',sourceVector({...z,bodyTime:t},hist),1,drawn?2:0.7);
    row.labels.push('edge');
  }
  const before=bars(t+300,a-300);
  z.departure=Math.max(0,...before.map(b=>s*(b.close-near)/z.range));
  z.tests=1;
  const x=reactionVector(test,view);
  if(e.zoneLabel!=null && event!=='miss') {
    add('reject','review',x,e.zoneLabel,e.weight);
    row.labels.push('reject');
    if(primary || isAudit) {
      add('quality','review',x,e.zoneLabel,e.weight);
      row.labels.push('quality');
    }
  }
  if(primary && sl && n<37 && event!=='miss') {
    const buffer=Math.min(s*far,s*test.extreme)-s*sl;
    if(buffer>0 && buffer<10) {
      add('stop','review',bufferVector(z,test.bar,test.extreme,0),Math.log1p(buffer));
      row.labels.push('stop');
    }
  }
  if((primary && tp && n!==28) || e.id==='audit-2') {
    const target=e.id==='audit-2'?4171.90:tp;
    const local=createBotState();
    for(const b of bars(a-36*3600,a)) advanceStructure(local,b);
    const opts=local.zones.filter(o=>o.side!==z.side && o.armed && !o.breakCount)
      .map(o=>({o,p:s===1?o.low:o.high})).filter(({p})=>s*(p-test.bar.close)>0)
      .sort((a,b)=>Math.abs(a.p-target)-Math.abs(b.p-target));
    if(opts.length && Math.abs(opts[0].p-target)<=z.range) {
      for(const {o,p} of opts) {
        const chosen=o===opts[0].o;
        if(chosen || (s*(p-target)<-z.range && n===39))
          add('target','review',objectiveVector(o,test.bar.close,a+300,local.sessions),+chosen,1);
      }
      row.labels.push('target');
    }
  }
}
for(const [y,w,...x] of history.entry.review) add('entry','review',x,y,w);
assert.equal(new Set(cases.filter(r=>r.primary).map(r=>parseInt(r.id))).size,42);
assert(data.stop.review.length>=10);
const raw=gzipSync(JSON.stringify(data),{level:9});
const summary={digest:createHash('sha256').update(raw).digest('hex'),bytes:raw.length,counts,
  reviewed:cases.length,pictures:new Set(cases.map(r=>r.image?.sha256).filter(Boolean)).size,
  rows:Object.fromEntries(Object.entries(data).map(([name,h])=>[name,[h.fit.length,h.validation.length,h.review.length]]))};
writeFileSync(file('observations.json.gz'),raw);
save('manifest.json',summary);
save('replay-cases.json',cases);
console.log(summary);
db.close();

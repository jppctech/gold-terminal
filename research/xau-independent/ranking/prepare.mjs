import {kept,save,path,hash} from './io.mjs';
import {view,origins,bands,fields} from './rank.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
const rows=kept(),months=[...new Set(rows.map(o=>o.month))].sort();
const masks={all:rows.map(()=>true),forward:rows.map(t=>t.month<'2026-01'),original:rows.map(t=>!t.m.priority)};
for(const m of months)masks[m]=rows.map(t=>t.month!==m);
const examples={origin:[],band:[]},reg={origin:.025,band:.065};
function add(head,g,pool,votes,weight){
  const x=pool.map(o=>o.x.map(a=>+a.toFixed(5)));
  assert(x.every(t=>t.every(Number.isFinite)&&t.length===fields[head].length),head+' '+x[0]?.length+' versus '+fields[head].length);
  const sum=votes.reduce((a,b)=>a+b,0);
  assert(sum>0&&votes.length===x.length&&pool.every(o=>Number.isFinite(o.prior)&&o.formed<=rows[g].r.anchor));
  examples[head].push({g,weight,x,prior:pool.map(t=>t.prior),targets:votes.map(a=>a/sum)});
}
for(const [g,{r,v,dual,m,e}] of rows.entries()){
  const {bars,j,side}=view(r);
  const labels=dual?[v.zone,m.zone]:[v.zone];
  const pool=origins(bars,j,side);
  add('origin',g,pool,pool.map(t=>+labels.some(z=>z.source===t.source)),e.sameSource?1:1.55);
  for(const z of labels){
    const i=bars.findIndex(b=>b.time===z.source);
    const opts=bands(bars,i,side);
    // One ballot per reviewed zone, shared across every acceptable edge.
    // Overlapping controls cannot turn into false negatives.
    const votes=opts.map(o=>matches(o.zone,z)?Math.exp(10*(overlap(o.zone,z)-1)):0);
    const weight=(e.selectedShape==='Custom'?2.5:1)/labels.length;
    add('band',g,opts,votes,weight);
  }
}
const raw=Buffer.from(JSON.stringify({version:3,fields,masks,examples,reg}));
const gz=gzipSync(raw,{level:9});writeFileSync(path('input.gz'),gz);
save('manifest.json',{sha:hash(raw),months,cases:rows.length,reg,train:Object.fromEntries(Object.entries(masks).map(([k,v])=>[k,v.filter(Boolean).length]))});
console.log('verified',rows.length,'reviews,',months.length,'calendar months,',gz.length,'compressed bytes');

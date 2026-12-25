import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {hash,local,save,labels,data} from './snapshot.mjs';
import {bands,context,fields,intentFeatures,origins,overlap,unpack} from './engine.mjs';

const annotations=labels();
const month=t=>new Date((t+19800)*1000).toISOString().slice(0,7);
const months=[...new Set(annotations.map(({r})=>month(r.anchor)))].sort();
const masks={all:months.map(()=>true),forward:months.map(m=>m<'2026-01')};
for(const m of months)masks[m]=months.map(k=>m!==k);
const examples={origin:[],shape:[],intent:[]},limits={later:0,unavailable:0,custom:0};
const add=(head,g,candidates,targets,weight=1)=>{
  const x=candidates.map(o=>o.x.map(v=>+v.toFixed(7)));
  assert(x.every(a=>a.length===fields[head].length&&a.every(Number.isFinite)));
  assert(targets.length===x.length&&Math.abs(targets.reduce((a,b)=>a+b,0)-1)<.0001);
  examples[head].push({g,weight,x,targets});
};
for(const {r,label:v} of annotations){
  const z=v.zone,g=months.indexOf(month(r.anchor)),tape=r.five.filter(o=>o[0]<=r.anchor).map(unpack);
  const pivot=tape.findIndex(b=>b.time===r.zone.source),source=tape.findIndex(b=>b.time===z.source);
  const ctx=context(tape.slice(0,pivot+3),r.zone.side);
  assert(ctx&&tape[pivot+2].time<r.anchor);
  const candidates=origins(ctx);
  const chosen=candidates.findIndex(o=>o.source===z.source&&z.side===r.zone.side);
  if(chosen>=0)add('origin',g,candidates,candidates.map((_,i)=>Number(i===chosen)));
  else if(source>pivot+1)limits.later++;
  else limits.unavailable++;
  // A later, independently confirmed source can teach geometry even when
  // it was not a legal choice at the first pivot's formation.
  const own=context(tape.slice(0,source+3),z.side);
  assert(own&&tape[source+2].time<r.anchor);
  const pool=bands(own,own.j),iou=pool.map(o=>overlap(o.zone,z)),best=Math.max(...iou);
  if(best<.9)limits.custom++;
  const values=iou.map(q=>Math.exp(10*(q-best)));
  const sum=values.reduce((a,b)=>a+b,0);
  add('shape',g,pool,values.map(v=>v/sum),Math.max(.1,best*best));
  if(v.trade!=='undecided'){
    const x=intentFeatures(z,tape.at(-1),tape.at(-2),own.unit);
    add('intent',g,[{x},{x:x.map(()=>0)}],v.trade==='take'?[1,0]:[0,1]);
  }
}
const raw=Buffer.from(JSON.stringify({version:1,fields,masks,examples}));
writeFileSync(local('input.gz'),gzipSync(raw,{level:9}));
const manifest={batch:data.digest,digest:hash(raw),counts:Object.fromEntries(Object.entries(examples).map(([k,a])=>[k,a.length])),
  limits,months,forwardTrain:annotations.filter(({r})=>month(r.anchor)<'2026-01').length};
save('manifest.json',manifest);
console.log(manifest);

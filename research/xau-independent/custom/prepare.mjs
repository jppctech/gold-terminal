import {samples,path,save,hash} from './source.mjs';
import {view,fields,sourceOptions,families} from './bands.mjs';
import {overlap} from '../refinement/engine.mjs';
import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const rows=samples().filter(t=>t.v.verdict==='accept');
const months=[...new Set(rows.map(t=>t.month))].sort();
const masks={all:rows.map(()=>true),forward:rows.map(t=>t.month<'2026-01'),original:rows.map(t=>!t.m.priority)};
for(const m of months)masks[m]=rows.map(t=>t.month!==m);
const examples={source:[],family:[],edge:[]};
const reg={source:.016,family:.035,edge:.085};
const counts={noSource:0,noFamily:0};
function add(head,g,pool,scores,weight){
  const x=pool.map(o=>o.x.map(a=>+a.toFixed(6)));
  assert(x.every(a=>a.length===fields[head].length&&a.every(Number.isFinite)));
  const sum=scores.reduce((a,b)=>a+b,0);
  assert(sum>0);
  examples[head].push({g,x,prior:pool.map(o=>o.prior),weight,targets:scores.map(v=>v/sum)});
}
for(const [g,{r,v,m,dual}] of rows.entries()){
  const {bars,j,side}=view(r);
  const choices=sourceOptions(bars,j,side);
  const labels=dual?[v.zone,m.zone]:[v.zone];
  const votes=choices.map(o=>+labels.some(z=>z.source===o.source&&z.side===side));
  if(votes.some(Boolean))add('source',g,choices,votes,1);
  else counts.noSource++;
  for(const z of labels){
    const i=bars.findIndex(o=>o.time===z.source);
    const fs=families(bars,i,z.side);
    assert(fs.length&&fs.every(o=>o.formed<=r.anchor),r.name);
    const scores=fs.map(f=>f.options.map(t=>overlap(t.zone,z)));
    const peaks=scores.map(x=>Math.max(...x)),best=Math.max(...peaks);
    if(best<.9)counts.noFamily++;
    // Classify the shape before resolving ties between neighbour levels.
    // Ten similar wick tips therefore never get ten times the vote.
    const weight=(best<.9?.2:1)/labels.length;
    const targets=peaks.map((q,i)=>Math.exp(24*(q-best))*(i<3&&q>=.9?4:1));
    add('family',g,fs,targets,weight);
    for(const [k,f] of fs.entries()){
      if(f.options.length<2||peaks[k]<Math.max(.68,best-.06))continue;
      add('edge',g,f.options,scores[k].map(q=>Math.exp(20*(q-peaks[k]))),weight);
    }
  }
}
const raw=Buffer.from(JSON.stringify({version:2,fields,reg,masks,examples}));
writeFileSync(path('input.gz'),gzipSync(raw,{level:9}));
const summary={digest:hash(raw),n:rows.length,months,counts,
  cases:Object.fromEntries(Object.entries(examples).map(([h,x])=>[h,x.length])),
  size:Object.fromEntries(Object.entries(masks).map(([k,v])=>[k,v.filter(Boolean).length]))};
save('training.json',summary);
console.log(summary);

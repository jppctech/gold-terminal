import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {get,save,digest,file} from './io.mjs';
import {local as proximity,adjacent,cols} from './local.mjs';
import {contextual} from './context.mjs';
import {describe,vectors} from './features.mjs';
import {overlap} from '../refinement/engine.mjs';
import {finalLock} from '../confirmation/final-check.mjs';
const {parent,rows,sets}=get('sets.json');
assert.equal(parent,finalLock());
const names=Object.keys(sets);
const fields=Object.keys(describe(sets.all[0].pool,rows[0].h)[0]);
const same=(z,t)=>z.side===t.side&&z.time===t.source;
const extra=Object.keys(contextual(sets.all[0].pool,rows[0].h)[0]);
const ids=[],pairs=[],index=new Map(),stats={};
// Only signed numeric contrasts go to training. Keep one vote per return.
for(const [k,groups] of Object.entries(sets)){
  const chosen=[],used=[];
  let weak=0,total=0;
  for(const {g,h,month,target,dual,moved} of rows){
    if(month===k||k==='forward'&&month>='2026-01')continue;
    const {pool}=groups[g];
    const right=pool.map((t,i)=>i).filter(i=>same(pool[i].zone,target))
      .sort((i,j)=>overlap(pool[j].zone,target)-overlap(pool[i].zone,target));
    if(!right.length)continue;
    const win=right[0],z=pool[win].zone,exact=overlap(z,target)>=.9;
    const other=pool.map((t,i)=>i).filter(i=>!same(pool[i].zone,target)&&!(dual&&same(pool[i].zone,dual)));
    if(!other.length)continue;
    // Closer competitors share price space or the same launch leg.
    const x=vectors(pool,h,fields),features=contextual(pool,h),context=features.map(Object.values);
    const importance=other.map(i=>{
      const a=pool[i].zone;
      return a.side===z.side?1+2*overlap(a,z)+Math.exp(-Math.abs(a.time-z.time)/1800):.5;
    });
    const sum=importance.reduce((a,b)=>a+b,0);
    const vote=other.map((i,j)=>[+(importance[j]/sum*(exact?1:.45)).toFixed(9),...x[win].map((v,k)=>Math.round((v-x[i][k])*1e5))]);
    const local=other.map(i=>{
      const a=pool[i].zone;
      return a.side===z.side ? .1+Math.exp(-Math.abs(a.time-z.time)/3600)+overlap(a,z):.1;
    });
    const mass=local.reduce((a,b)=>a+b,0);
    const contrasts=other.map((i,j)=>[+(local[j]/mass*(exact?1:.45)).toFixed(9),...context[win].map((v,k)=>Math.round((v-context[i][k])*1e5))]);
    const near=other.filter(i=>adjacent(pool[i].zone,z)),ctx=proximity(features);
    const short=near.map(i=>[+((moved?3:1)*(exact?1:.45)/near.length).toFixed(9),...ctx[win].map((v,k)=>Math.round((v-ctx[i][k])*1e5))]);
    const id=JSON.stringify([vote,contrasts,short]);
    if(!index.has(id)){index.set(id,pairs.length);pairs.push([vote,contrasts,short]);}
    chosen.push(index.get(id));used.push(g);total+=vote.length;
    if(!exact)weak++;
  }
  stats[k]={used,weak,total,local:chosen.reduce((s,i)=>s+pairs[i][2].length,0)};
  ids.push(chosen);
}
const body=Buffer.from(JSON.stringify({pairs,ids})),blob=gzipSync(body);
const sha=n=>digest(readFileSync(new URL(n,import.meta.url)));
const manifest={parent,digest:digest(body),names,fields,extra,cols,stats,hashes:Object.fromEntries(
  ['collect.mjs','features.mjs','prepare.mjs','fit.py','rank.mjs','context.mjs','scope.mjs','local.mjs','../private/competition-6/sets.json'].map(n=>[n,sha(n)]))};
writeFileSync(file('input.gz'),blob);
save('manifest.json',manifest);
console.log(blob.length,'bytes',fields.length,'features',names.length,'fits',stats.all.used.length,stats.all.total,stats.all.weak,manifest.digest);

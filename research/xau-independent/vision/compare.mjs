import './freeze.mjs';
import {get,save} from './io.mjs';
import {screen,bot,configure} from './engine.mjs';
import {get as r6} from '../competition/io.mjs';
import {audit} from '../competition/market.mjs';
import {bytes} from '../competition/lock.mjs';
import {digest} from './io.mjs';
import {journal} from './journal.mjs';
import {matches} from '../refinement/engine.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
import assert from 'node:assert/strict';

const {meta,daysOut,lag,hashes,sha,margin}=get('manifest.json');
for(const day of daysOut)assert.equal(digest(bytes(day)),hashes[day]);
const targets=new Map(r6('review.json').later.map(v=>[v.id,v.target]));
const all=get('metrics.json'),check=[];
for(const size of ['4','2']){
  const cuda=get(size+'-answer-cuda.json'),cpu=get(size+'-answer-cpu.json');
  assert.equal(cuda.sha,sha);assert.equal(cpu.sha,sha);assert.equal(cpu.lam,cuda.lam);
  assert.equal(cuda.tuned.length,meta.length);assert.equal(cpu.tuned.length,meta.length);
  let worst=0;
  const lookup=new Map(),rows=[];
  for(const [i,m] of meta.entries()){
    const {id,options,base,custom,key,role}=m;
    const logit=cuda.tuned[i],raw=logit.indexOf(Math.max(...logit));
    worst=Math.max(worst,...logit.map((v,k)=>Math.abs(v-cpu.tuned[i][k])));
    assert.equal(raw,cpu.tuned[i].indexOf(Math.max(...cpu.tuned[i])));
    const confidence=1/logit.reduce((a,n)=>a+Math.exp(n-logit[raw]),0);
    const abstain=confidence<margin||raw>=options.length;
    const choice=abstain?base:raw;
    if(role==='later'){
      const z=options[choice],t=targets.get(id),strict=!!matches(z,t),before=!!matches(options[base],t);
      rows.push({id,custom,before,strict,gained:strict&&!before,lost:before&&!strict,source:z.side===t.side&&z.source===t.source,
        rawStrict:!!matches(options[raw],t),changed:choice!==base,declined:abstain,available:options.some(o=>matches(o,t)),raw,confidence,choice});
    }else if(role!=='fit')lookup.set(key,{choice,base,abstain});
  }
  assert(worst<.0001);
  const counts=rs=>({n:rs.length,...Object.fromEntries(['source','strict','rawStrict','available','gained','lost','changed','declined']
    .map(k=>[k,rs.filter(e=>e[k]).length]))});
  function make(){
    const cache={requests:0,missing:0,changed:0,declined:0};
    return {cache,select:(pool,order,h)=>{
      const {id,indices}=screen(pool,order,h),p=lookup.get(id);
      cache.requests++;
      if(!p){cache.missing++;return order[0]}
      assert.equal(indices[p.base],order[0]);
      if(p.abstain)cache.declined++;
      if(p.choice!==p.base)cache.changed++;
      return indices[p.choice];
    }};
  }
  const j=make(),live=make(),name=size+'B-centered';
  const {rows:cases,...stats}=journal(j.select,false);
  const {trades}=play(daysOut,{bot:bot(live.select),configure,lag});
  const ledger=audit(trades,'R6',true);
  all[name]={all:counts(rows),custom:counts(rows.filter(v=>v.custom)),journal:{...stats,cache:j.cache},metrics:summary(ledger),cache:live.cache,worst};
  save('bench-'+name+'.json',{...all[name],rows,cases,ledger});
}
save('comparison.json',all);
console.table(Object.entries(all).map(([key,v])=>({key,n:v.all.n,raw:v.all.rawStrict,strict:v.all.strict,source:v.all.source,
  custom:v.custom.strict,change:v.all.changed,entries:v.journal?.matchedEntry,bad:v.journal?.bad,netR:v.metrics?.netR})));

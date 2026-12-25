import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest,save,get,file} from './io.mjs';
import {lock,bytes} from '../competition/lock.mjs';
import {get as r6} from '../competition/io.mjs';
import {matches} from '../refinement/engine.mjs';
import {play,summary} from '../../xau-coach/tape.mjs';
import {bot,screen,configure} from './engine.mjs';
import {journal} from './journal.mjs';
import {audit} from '../competition/market.mjs';

const manifest=get('manifest.json'),{meta,sha,parent,hashes,daysOut,margin,lag}=manifest;
assert.equal(lock(),parent);
assert.equal(digest(readFileSync(file('reviews.gz'))),sha);
for(const d of daysOut)assert.equal(digest(bytes(d)),hashes[d]);
const target=new Map(r6('review.json').later.map(r=>[r.id,r.target]));
assert.equal(target.size,30);
const baseline=meta.map(m=>({choice:m.base,raw:m.base,confidence:null,abstain:false}));
const decisions={R6:baseline};
for(const size of ['4','2']){
  const output=get(size+'-result.json'),verified=get(size+'-local.json');
  assert.equal(output.sha,sha);
  assert.equal(verified.result,digest(readFileSync(file(size+'-result.json'))));
  assert.equal(verified.disagreement,0);
  assert.equal(verified.policyChanges,0);
  assert.equal(output.rank,manifest.rank);
  assert.equal(output.steps,manifest.updates);
  assert.equal(output.seed,manifest.seed);
  assert.equal(output.distillation,size==='2');
  for(const stage of ['base','tuned']){
    assert.equal(output[stage].length,meta.length);
    decisions[size+'B-'+stage]=output[stage].map((row,i)=>{
      assert(row.length===5&&row.every(Number.isFinite));
      const {options,base}=meta[i],max=Math.max(...row),raw=row.indexOf(max);
      const confidence=1/row.reduce((s,v)=>s+Math.exp(v-max),0);
      const abstain=raw>=options.length||confidence<margin;
      return {choice:abstain?base:raw,raw,confidence,abstain};
    });
  }
}

const numeric=get('numeric.json');
assert.equal(numeric.sha,sha);
assert.equal(numeric.tuned.length,meta.length);
decisions.numeric=numeric.tuned.map((row,i)=>{
  assert(row.length===5&&row.every(Number.isFinite));
  const {options,base}=meta[i],max=Math.max(...row),raw=row.indexOf(max);
  const confidence=1/row.reduce((s,v)=>s+Math.exp(v-max),0);
  const abstain=raw>=options.length||confidence<margin;
  return {choice:abstain?base:raw,raw,confidence,abstain};
});
const evals={};
const reviewIndex=meta.flatMap((m,i)=>m.role==='later'?[i]:[]);
assert.equal(reviewIndex.length,30);
for(const [key,pred] of Object.entries(decisions)){
  function score(i){
    const {options,base,custom,id}=meta[i],t=target.get(id),p=pred[i],z=options[p.choice];
    const source=z.source===t.source&&z.side===t.side;
    const strict=!!matches(z,t),before=!!matches(options[base],t);
    return {id,custom,source,strict,before,gained:strict&&!before,lost:before&&!strict,
      changed:p.choice!==base,declined:p.abstain,rawStrict:!!matches(options[p.raw],t),
      available:options.some(o=>matches(o,t)),...p};
  }
  function counts(r){
    return {n:r.length,...Object.fromEntries(['source','strict','gained','lost','changed','declined','rawStrict','available'].map(k=>[k,r.filter(v=>v[k]).length]))};
  }
  const rows=reviewIndex.map(score);
  const all=counts(rows),custom=counts(rows.filter(r=>r.custom));
  if(key==='R6')assert.deepEqual([all.source,all.strict],[16,12]);
  const result=evals[key]={all,custom,rows};
  if(key.endsWith('base'))continue;
  const lookup=new Map();
  meta.forEach((m,i)=>{if(['journal','ticks'].includes(m.role))lookup.set(m.key,{m,p:pred[i]})});
  function picker(){
    const stats={requests:0,missing:0,changed:0,declined:0};
    function select(pool,order,h){
      stats.requests++;
      const {id,indices}=screen(pool,order,h),item=lookup.get(id);
      if(!item){stats.missing++;return order[0]}
      assert.equal(indices[item.m.base],order[0]);
      if(item.p.abstain)stats.declined++;
      const choice=indices[item.p.choice];
      if(choice!==order[0])stats.changed++;
      return choice;
    }
    return {select,stats};
  }
  const j=picker(),q=picker();
  const labels=journal(j.select,key==='R6');
  result.journal={...labels,cache:j.stats};
  const {trades,stats}=play(daysOut,{bot:bot(q.select),configure,lag});
  const ledger=audit(trades,'R6',true);
  result.market={ledger,stats,cache:q.stats,metrics:summary(ledger)};
  save('bench-'+key+'.json',result);
}
save('metrics.json',Object.fromEntries(Object.entries(evals).map(([name,v])=>{
  const {rows,...journal}=v.journal??{};
  return [name,{all:v.all,custom:v.custom,journal,metrics:v.market?.metrics,cache:v.market?.cache}];
})));
console.table(Object.entries(evals).map(([name,v])=>({name,raw:v.all.rawStrict,strict:v.all.strict,
  source:v.all.source,custom:v.custom.strict,wins:v.all.gained,losses:v.all.lost,
  entry:v.journal?.matchedEntry,bad:v.journal?.bad,netR:v.market?.metrics.netR})));

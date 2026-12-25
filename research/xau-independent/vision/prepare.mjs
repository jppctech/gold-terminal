import {rank,screen,bot,configure} from './engine.mjs';
import {matches} from '../refinement/engine.mjs';
import {get as r6} from '../competition/io.mjs';
import {lock,bytes} from '../competition/lock.mjs';
import {get as r5} from '../confirmation/io.mjs';
import {cases,bars,group} from '../journal.mjs';
import {days,play} from '../../xau-coach/tape.mjs';
import {gzipSync} from 'node:zlib';
import {writeFileSync,readFileSync} from 'node:fs';
import {save,file,digest} from './io.mjs';
import assert from 'node:assert/strict';

const parent=lock(),{rows,sets}=r6('sets.json'),ranking=rank('forward');
const payload=[],meta=[],daysOut=days.filter(v=>v>='2026-10-01'&&v<='2026-10-12');
assert.equal(daysOut.length,8);
const zone=({zone:{time,side,low,high}})=>({source:time,side,low,high});
function add(input,y,extra){payload.push([input,y]);meta.push(extra)}
const unique=new Set();
for(const row of rows){
  const {id,month,g,a,h,custom,target}=row,train=month<'2026-01';
  const {pool,prior}=sets.forward[g],{order}=ranking(pool,pool[prior],h);
  assert.equal(h.at(-1).time,a);
  for(let shift=0;shift<(train?Math.min(4,pool.length):1);shift++){
    const {indices,input,id:key}=screen(pool,order,h,shift);
    if(!shift){assert(!unique.has(key));unique.add(key)}
    const options=indices.map(i=>zone(pool[i]));
    const y=train?options.findIndex(z=>matches(z,target)):-1;
    add(input,train?(y<0?4:y):-1,{key,id,g,shift,custom,options,base:indices.indexOf(order[0]),role:train?'fit':'later'});
  }
}
// For market and journal, log only the contacts seen on a frozen dry pass.
// Later divergent states outside the dry cache retain R6's selection.
const packed=new Map();
function collect(role){
  return (pool,order,h)=>{
    const {indices,input,id:key}=screen(pool,order,h);
    if(!packed.has(key)){
      packed.set(key,true);
      add(input,-1,{role,key,base:indices.indexOf(order[0]),options:indices.map(i=>zone(pool[i]))});
    }
    return order[0];
  };
}
for(const row of r5('journal-scoped.json').rows){
  const e=cases.find(t=>t.id===row.id),a=e.testBar.time;
  const model=bot(collect('journal'),group(e)),state=model.createBotState();
  for(const b of bars('1m',Math.min(a-36*3600,e.source.time-7200),a+240)){
    model.processMinute(state,b,{live:b.time>=a,inspect:b.time===a+240?()=>{}:null});
  }
}
const hashes=Object.fromEntries(daysOut.map(d=>[d,digest(bytes(d))]));
play(daysOut,{bot:bot(collect('ticks')),configure,lag:2000});
const config={parent,hashes,daysOut,lag:2000,margin:.65,seed:27183,rank:8,updates:120,meta};
const buf=gzipSync(JSON.stringify(payload));
save('manifest.json',{...config,sha:digest(buf)});
writeFileSync(file('reviews.gz'),buf);
console.log(buf.length,Object.entries(Object.groupBy(meta,m=>m.role)).map(([k,r])=>[k,r.length]),
  'training counts',payload.filter(r=>r[1]>=0).reduce((t,[,y])=>{t[y]++;return t},[0,0,0,0,0]));

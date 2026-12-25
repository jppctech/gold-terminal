import assert from 'node:assert/strict';
import {get as r4} from '../selection/io.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import {get,save} from './io.mjs';
import {compile as broad} from './rank.mjs';
import {compile as consensus} from './scope.mjs';
import {compile as local} from './local.mjs';

const {sets,rows}=get('sets.json'),origin=r4('review.json').data;
const gpu=get('gpu.json'),man=get('manifest.json');
function audit({id,g,a,h,month,custom,target,moved,dual},forward=false){
  const f=forward?'forward':month;
  const {prior,pool}=sets[f][g],initial=pool[prior];
  const z=i=>{
    if(!pool[i])return null;
    const {time:source,formed,side,low,high,variant}=pool[i].zone;
    return {source,formed,side,low,high,variant};
  };
  const same=i=>!!z(i)&&z(i).source===target.source&&z(i).side===target.side;
  const ok=i=>!!matches(z(i),target);
  const prev=origin[g][forward?'forward':'now'];
  const first=pool.findIndex((_,i)=>ok(i));
  assert.equal(first>=0,prev.qualified);
  assert.equal(ok(prior),prev.matched);
  const score=i=>({draw:z(i),source:same(i),match:ok(i),either:ok(i)||!!matches(z(i),dual),
    strong:ok(i)&&pool[i].strong,iou:same(i)?overlap(z(i),target):0});
  const result={id,a,month,custom,target,moved,dual,available:first>=0,reason:prev.reason,
    total:pool.length,preferred:z(first),r4:score(prior)};
  for(const [name,build] of Object.entries({a6:broad,b6:consensus,r6:local})){
    const {index,order,why,lead}=build(gpu,man,f).rank(pool,initial,h);
    const rank=order.findIndex(ok)+1;
    result[name]={...score(index),changed:index!==prior,rank:rank||null,top3:rank>0&&rank<=3,why,lead,
      alternatives:order.slice(1,3).map(z)};
  }
  return result;
}
const byMonth=rows.map(r=>audit(r)),later=rows.filter(r=>r.month>='2026-01').map(r=>audit(r,true));
const stats={};
const count=(x,k)=>x.filter(k).length;
for(const [key,d] of Object.entries({all:byMonth,custom:byMonth.filter(r=>r.custom),
  moved:byMonth.filter(r=>r.moved),lost:byMonth.filter(r=>r.available&&!r.r4.match),later})){
  stats[key]={n:d.length,available:count(d,r=>r.available)};
  for(const v of ['r4','a6','b6','r6']){
    stats[key][v]={...Object.fromEntries(['source','match','strong','either','top3','changed'].map(k=>[k,count(d,r=>r[v][k])])),
      gains:count(d,r=>r[v].match&&!r.r4.match),losses:count(d,r=>!r[v].match&&r.r4.match)};
  }
}
const gates=['all','custom','moved'].map(s=>stats[s].r6.match-stats[s].b6.match);
assert(gates.every(n=>n>=0)&&gates.some(n=>n>0));
assert.equal(stats.lost.n,40);
console.table(Object.entries(stats).map(([k,t])=>({k,n:t.n,prior:t.r4.match,broad:t.a6.match,
 consensus:t.b6.match,chosen:t.r6.match,source:t.r6.source,top3:t.r6.top3,gain:t.r6.gains,loss:t.r6.losses})));
save('review.json',{stats,byMonth,later});

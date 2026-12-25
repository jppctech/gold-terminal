import {kept,read,save,prior,fitted} from './io.mjs';
import {compile,propose,arrange,view} from './rank.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import assert from 'node:assert/strict';
const old=prior('evaluation-gpu.json'),rows=kept(),file=process.argv.includes('--gpu')?'gpu':'cpu',raw=fitted(file+'.json');
assert.equal(raw.digest,read('manifest.json').sha);
function check({r,v,m,dual,month,e},fold){
  const z=v.zone,model=compile(raw,fold),{choices,options}=propose(r,model),b=options[0];
  const {bars,j,side}=view(r),i=bars.findIndex(o=>o.time===z.source);
  const own=arrange(bars,i,side,model);
  const correct=t=>matches(t.zone,z),rank=choices.findIndex(correct)+1;
  assert(choices.every(o=>o.formed<=r.anchor)&&rank>0);
  return {id:r.name,shape:e.selectedShape,shift:i-j,month,priority:!!m.priority,rank,ownRank:own.findIndex(correct)+1,
    source:b.zone.source===z.source,first:correct(b),dual:correct(b)||dual&&matches(b.zone,m.zone),
    three:options.some(correct),known:correct(own[0]),iou:overlap(b.zone,z),
    selected:b.method,desired:choices[rank-1].method,options};
}
function tally(a,base=old.cv){
  const prev=a.map(t=>base.find(o=>o.id===t.id));
  const n=(a,k)=>a.filter(o=>o[k]).length;
  return {n:a.length,old:n(prev,'top'),first:n(a,'first'),dual:n(a,'dual'),old3:n(prev,'three'),three:n(a,'three'),
    src:n(a,'source'),known:n(a,'known'),median:a.map(t=>t.rank).sort((a,b)=>a-b)[a.length>>1]};
}
const cv=rows.map(o=>check(o,o.month)),forward=rows.filter(o=>o.month>='2026-01').map(o=>check(o,'forward')),
  original=rows.filter(o=>o.m.priority).map(o=>check(o,'original'));
const stats={all:tally(cv),full:tally(cv.filter(t=>t.shape==='Full candle')),wick:tally(cv.filter(t=>t.shape==='Wick')),
  custom:tally(cv.filter(t=>t.shape==='Custom')),priority:tally(cv.filter(t=>t.priority)),
  shifted:tally(cv.filter(t=>t.shift)),forward:tally(forward,old.forward),original:tally(original,old.original)};
const outcome={stats,cv,forward,original};
if(file==='gpu'){
  const cpu=read('evaluation-cpu.json');
  assert.deepEqual(stats,cpu.stats);
  for(const k of ['cv','forward','original']){
    const replay=a=>a[k].map(t=>[t.id,t.rank,t.ownRank,t.options.map(o=>o.zone)]);
    assert.deepEqual(replay(cpu),replay(outcome));
  }
}
save('evaluation-'+file+'.json',outcome);
console.table(stats);

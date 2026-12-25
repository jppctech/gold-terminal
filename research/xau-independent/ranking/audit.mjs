import {kept,prior,save} from './io.mjs';
import {view,propose,compile,families} from '../custom/bands.mjs';
import {matches} from '../refinement/engine.mjs';
import assert from 'node:assert/strict';
const gpu=prior('gpu.json'),old=prior('evaluation-gpu.json').cv;
const rows=kept().map(({r,e,v,month})=>{
  const {bars,j,side}=view(r),z=v.zone,i=bars.findIndex(b=>b.time===z.source);
  const {choices,options,origins}=propose(r,compile(gpu,month));
  const winner=choices[0],correct=o=>matches(o.zone,z),pos=choices.findIndex(correct);
  assert(pos>=0);assert.deepEqual(options,old.find(o=>o.id===r.name).options);
  const own=choices.filter(o=>o.zone.source===z.source);
  const immediate=families(bars.slice(0,i+3),i,side).flatMap(f=>f.options).some(correct);
  const available=Math.min(...choices.filter(correct).map(o=>o.formed));
  const same=winner.zone.source===z.source;
  return {id:r.name,shape:e.selectedShape,shift:i-j,n:choices.length,immediate,
    sourceRank:origins.findIndex(o=>o.source===z.source)+1,rank:pos+1,rankOwn:own.findIndex(correct)+1,
    available,reason:pos===0?'match':!same?'origin':own.filter(correct).some(o=>o.family===winner.family)?'within family':'shape',
    method:winner.method,matching:choices[pos].method,winner:winner.zone,chosen:z};
});
function describe(a){
  const middle=k=>a.map(r=>r[k]).sort((a,b)=>a-b)[a.length>>1];
  return {n:a.length,medianPool:middle('n'),medianRank:middle('rank'),twoCloses:a.filter(r=>r.immediate).length,
    any:a.filter(r=>r.rank>0).length,reasons:Object.fromEntries(Object.entries(Object.groupBy(a,r=>r.reason)).map(([k,v])=>[k,v.length]))};
}
const stats={all:describe(rows),custom:describe(rows.filter(r=>r.shape==='Custom'))};
save('audit.json',{stats,rows});console.log(stats);

import assert from 'node:assert/strict';
import {bars,read as local} from '../journal.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {aggregateFive} from '../../../lib/xau-zones.mjs';
import {updateBook} from '../../../lib/xau-structure.mjs';
import {compile as geometry} from '../ranking/rank.mjs';
import {kept,fitted} from '../ranking/io.mjs';
import {matches} from '../refinement/engine.mjs';
import {draw,choose} from '../selection/origins.mjs';
import {compile} from '../selection/model.mjs';
import {get as r4} from '../selection/io.mjs';
import {save} from './io.mjs';
import {finalLock} from '../confirmation/final-check.mjs';
const parent=finalLock(),base=compileIndependent(local('weights.json'));
const raw=fitted('gpu.json'),prior=r4('gpu.json'),orig=r4('review.json').data;
const rows=kept().map(({r,v,m,dual,month},g)=>{
  const o=orig[g],a=r.anchor,h=[];
  assert.equal(o.id,r.name);assert.equal(o.anchor,a);assert.deepEqual(v.zone,o.target);
  const tape=bars('1m',a-36*3600,a+240),minutes=[];
  for(const b of tape){
    if(b.time%300===0||b.time!==minutes.at(-1)?.time+60)minutes.length=0;
    minutes.push(b);
    const five=aggregateFive(minutes);
    if(five)h.push(five);
  }
  assert.equal(h.at(-1).time,a);
  return {id:r.name,a,g,custom:o.custom,target:v.zone,month,dual:dual?m.zone:null,
    moved:m.zone.source!==v.zone.source,h};
});
const sets={},folds=['all','forward',...[...new Set(rows.map(t=>t.month))].sort()];
const clean=z=>z?{source:z.time,side:z.side,low:z.low,high:z.high,variant:z.variant,formed:z.formed}:null;
for(const fold of folds){
  const geom=geometry(raw,fold),fit=compile(prior,fold);
  sets[fold]=rows.map(({g,a,h,month,target})=>{
    const book={hist:[],pivots:[]};
    for(const b of h){
      const r=updateBook(book,b,base);
      draw(book,r,geom,{refine:true});
      if(b.time!==a)continue;
      const {pool,test}=choose(r.tests,book.hist,base,fit);
      const prior=pool.indexOf(test);
      if(fold===month||fold==='forward'&&month>='2026-01'){
        const ref=fold===month?orig[g].now:orig[g].forward;
        assert.deepEqual(clean(test?.zone),ref.selected);
        assert.equal(pool.some(p=>matches(clean(p.zone),target)),ref.qualified);
      }
      assert(pool.every(t=>t.zone.formed<=a&&t.bar.time===a));
      return {prior,pool:pool.map(t=>({zone:t.zone,first:t.first,bar:t.bar,strong:t.strong}))};
    }
    throw Error('Missing return');
  });
  console.log(fold,sets[fold].reduce((s,t)=>s+t.pool.length,0));
}
save('sets.json',{parent,rows,sets});

import {get as r6} from '../competition/io.mjs';
import {get as r7} from '../vision/io.mjs';
import {bars} from '../journal.mjs';
import {epoch} from '../../xau-coach/tape.mjs';
import {belowDemand} from '../vision/trap.mjs';
import {overlap} from '../refinement/engine.mjs';
import {get,save} from './io.mjs';
import {createBook,advance} from './structure.mjs';
import {compile,assess,counts} from './rank.mjs';
import {freeze} from './freeze.mjs';
import {journal} from './journal.mjs';
import assert from 'node:assert/strict';
const {signature}=freeze(),rank=compile(),policy=get('policy.json'),screens=get('screens.json');
const result={signature};
for(const key of ['later','byMonth']){
  const list=r6('review.json')[key].map(r=>{
    const {target,custom,id,a,month}=r,prior=r.r6.draw;
    const fold=key==='later'?'forward':month;
    const evaluate=(p,z)=>assess(rank(screens[id],z,fold,p),target);
    return {id,target,custom,a,month,prior:{z:prior,match:r.r6.match,source:r.r6.source,available:r.available},
      independent:evaluate(policy.bare,null),combined:evaluate(policy.combined,prior)};
  });
  const stats=Object.fromEntries(['prior','independent','combined'].map(k=>[k,
    counts(list.map(r=>({...r[k],custom:r.custom})))]));
  const fixed=list.filter(r=>r.combined.match&&!r.prior.match).map(r=>r.id);
  const lost=list.filter(r=>!r.combined.match&&r.prior.match).map(r=>r.id);
  if(key==='later')assert(stats.prior.match===12&&stats.prior.source===16);
  result[key]={list,stats,fixed,lost};console.log(key,stats,fixed,lost);
}
result.journal={};
for(const mode of ['R7','R8']){
  const {rows,...count}=journal(mode,false);
  if(mode==='R7')assert.deepEqual(count,r7('direct.json').cases);
  result.journal[mode]={rows,count};console.log(mode,count);
}
result.carry=[];
for(const {id,anchor,band} of r7('study.json').rows.filter(o=>['43','44'].includes(o.id))){
  const a=epoch(anchor),book=createBook();
  let hits;
  for(const b of bars('5m',a-4*86400,a))hits=advance(book,b);
  assert.equal(book.hist.at(-1).time,a);
  const minutes=bars('1m',a+300,a+540);
  for(const parent of book.parents.filter(o=>o.side==='long')){
    const contact=hits.some(h=>h.origin.time===parent.time&&h.origin.side===parent.side&&
      h.bands.some(b=>b.variant==='Defended base'));
    const signal=belowDemand(parent,book.hist.at(-2),book.hist.at(-1),minutes,a+600);
    result.carry.push({id,parent,iou:overlap(parent,{low:band[0],high:band[1]}),contact,signal});
  }
}
save('review.json',result);console.log(result.carry);

import {get,save} from './io.mjs';
import {get as r8} from '../structure8/io.mjs';
import {get as r6} from '../competition/io.mjs';
import {same} from '../structure8/rank.mjs';
import {matches} from '../refinement/engine.mjs';
import {choices,compile,select} from './choices.mjs';
const earlier=r8('review.json').byMonth.list.filter(r=>r.month<'2026');
const {rows}=r6('sets.json'),screens=r8('screens.json'),fit=compile(get('cpu.json'));
const dev=earlier.map(r=>{
  const prior=r.combined.z,h=rows.find(v=>v.id===r.id).h;
  const list=choices(screens[r.id],prior,h);
  return {...r,prior,values:[0,1,2,3].map(j=>fit(list,'dev'+r.month,j))};
});
const results=[];
function grade(policy){
  let strict=0,custom=0,source=0,changes=0,lost=0,gained=0;
  for(const r of dev){
    let d={z:r.prior};
    if(policy){
      const src=r.values[policy.index],edges=r.values[policy.widthIndex];
      const joint=src===edges?src:src.map((v,k)=>({...v,options:edges[k].options}));
      d=select(joint,r.prior,policy);
    }
    const ok=matches(d.z,r.target);
    if(ok){strict++;custom+=+r.custom}
    if(same(d.z,r.target))source++;
    if(r.combined.match&&!ok)lost++;
    if(!r.combined.match&&ok)gained++;
    if(d.hit)changes++;
  }
  return {policy,strict,source,custom,gained,lost,changes,score:strict+.35*source+.6*custom-.2*lost};
}
const baseline=grade(null);
for(const index of [3,2,1,0])for(const widthIndex of [3,2,1,0])for(const blend of [.5,1,0])
  for(const lead of [1.5,.75,.25,0])for(const edgeLead of [1.5,.75,.25,0]){
    results.push(grade({index,widthIndex,blend,lead,edgeLead}));
  }
results.sort((a,b)=>b.score-a.score||a.changes-b.changes);
const chosen=results.find(r=>r.custom>=baseline.custom&&r.source>=baseline.source&&r.gained>0)??results[0];
console.log({baseline,chosen,best:results[0]});
save('dev.json',{baseline,results});save('policy.json',chosen.policy);

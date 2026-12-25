import {choices,compile,select} from './choices.mjs';
import {get} from './io.mjs';
import {asTest} from '../structure8/structure.mjs';
export function decider(weights=get('gpu.json'),policy=get('policy.json')){
  const score=compile(weights);
  return function decide(hits,prior,history,fold){
    // A confirmed base returned from a different session keeps its geometry.
    if(!prior||prior.variant==='Defended base')return {z:prior,why:'Protected'};
    const list=choices(hits,prior,history);
    const values=score(list,fold,policy.index);
    if(policy.widthIndex!==policy.index){
      const other=score(list,fold,policy.widthIndex);
      for(const [k,v] of values.entries())v.options=other[k].options;
    }
    const d=select(values,prior,policy);
    if(d.hit&&asTest(d.hit,d.band).outside)return {z:prior,why:'Outside'};
    return d;
  };
}

import {aggregateFive} from '../../../lib/xau-zones.mjs';

// A rejection can block the same visit, not an unrelated level after
// price has departed through the other edge. Never reset on partial data.
export function expireDisjoint(state,minute){
  if(minute.time%300!==240||state.lastTime!==minute.time-60||!state.vetoed.size)return 0;
  const five=aggregateFive([...state.minutes,minute]);
  if(!five)return 0;
  let cleared=0;
  for(const [side,z] of state.vetoed){
    const through=side==='short'?five.low>z.high:five.high<z.low;
    if(through){state.vetoed.delete(side);cleared++;}
  }
  return cleared;
}
export function separated(base,count=()=>{}){
  return {...base,processMinute(s,b,opts){
    const n=expireDisjoint(s,b);
    if(n)count(n);
    return base.processMinute(s,b,opts);
  }};
}

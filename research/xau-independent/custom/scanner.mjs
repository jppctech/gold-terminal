// Research-only adapter. The independent scanner evaluates the previous
// book before inserting a newly confirmed pivot. Never rewrite an order,
// settled drawing, open contact or earlier pivot in place.
import {makeScanner} from '../../../lib/xau-independent.mjs';
import {shapes,sourceOptions} from './bands.mjs';
import {overlap} from '../refinement/engine.mjs';
const merit=(o,w)=>o.x.reduce((a,x,i)=>a+x*w[i],o.prior);
export function customScanner(base,model,{specialist=false}={}){
  const scanner=makeScanner(base);
  function createBotState(){
    const s=scanner.createBotState();
    s.policyId=(specialist?'specialist-2-':'custom-2-')+s.policyId;
    Object.assign(s.gates,{candidates:0,changed:0,custom:0,preferredOlder:0,uncertain:0});
    return s;
  }
  function processMinute(state,b,options){
    const last=state.lastFive;
    scanner.processMinute(state,b,options);
    if(last===state.lastFive)return;
    const hist=state.fives,now=state.lastFive+300,book=state.book.pivots;
    for(const z of book.slice(-2)){
      if(z.formed!==now||z.time!==hist.at(-3)?.time)continue;
      state.gates.candidates++;
      const j=hist.length-3;
      const [best,second]=shapes(hist,j,z.side,model);
      if(!best||best.formed!==now||best.merit<.4||best.merit<1.5*(second?.merit??0)||
        (specialist&&best.family<2)){
        state.gates.uncertain++;
        continue;
      }
      // Apply the source head only to competing confirmed, still untested
      // pivots. Replacing a past visit or a live order is never allowed.
      const active=book.filter(o=>o.side===z.side&&o.time<z.time&&z.time-o.time<=15*300&&
        !o.broken&&!o.tests&&!o.visiting&&overlap(o,best.zone)>=.5);
      if(active.length){
        const pool=sourceOptions(hist,j,z.side),own=pool.find(o=>o.i===j);
        if(own&&pool.some(o=>o.formed<=now&&active.some(a=>a.time===o.source)&&
          merit(o,model.source)>merit(own,model.source)+Math.log(1.5))){
          book.splice(book.indexOf(z),1);
          state.gates.preferredOlder++;
          continue;
        }
      }
      if(z.low===best.zone.low&&z.high===best.zone.high)continue;
      z.low=best.zone.low;z.high=best.zone.high;z.variant='custom-2 '+best.method;
      z.reviewSupport=best.merit;
      state.gates.changed++;
      if(best.family>=2)state.gates.custom++;
    }
  }
  return {...scanner,createBotState,processMinute};
}

// Second, exploratory ablation. A new boundary needs 2:1 support over
// the sum of all other source/edge choices before changing a paper setup.
// This is a relative ranking margin, never a calibrated probability.
import {makeScanner} from '../../../lib/xau-independent.mjs';
import {predict} from './engine.mjs';
export function selectiveScanner(base,model){
  const original=makeScanner(base);
  function processMinute(state,b,options){
    const last=state.lastFive;
    original.processMinute(state,b,options);
    if(last===state.lastFive)return;
    for(const z of state.book.pivots.slice(-2)){
      if(z.formed!==state.lastFive+300)continue;
      const picked=predict(state.fives,z.side,model);
      if(!picked||picked.zone.source!==z.time||picked.support<2/3)continue;
      if(z.low===picked.zone.low&&z.high===picked.zone.high)continue;
      z.low=picked.zone.low;z.high=picked.zone.high;z.variant='selective '+picked.method;
      z.reviewSupport=picked.support;
      state.gates.reviewed++;
    }
  }
  function createBotState(){
    const s=original.createBotState();s.policyId='selective-1-'+s.policyId;s.gates.reviewed=0;return s;
  }
  return {...original,createBotState,processMinute};
}

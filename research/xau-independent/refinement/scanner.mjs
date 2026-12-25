// Paper research adapter. Keep the independent benchmark files byte-for-byte
// intact. Each band is set exactly once, before its first possible test.
import {makeScanner} from '../../../lib/xau-independent.mjs';
import {predict} from './engine.mjs';
export function reviewedScanner(base,model) {
  const scanner=makeScanner(base);
  function processMinute(state,bar,options={}){
    const prior=state.lastFive;
    // The independent scanner publishes new pivots after evaluating the old
    // book. A new pivot cannot have a pending order on its formation bar.
    scanner.processMinute(state,bar,options);
    if(state.lastFive===prior)return;
    const hist=state.fives,at=hist.at(-1)?.time+300;
    for(let i=state.book.pivots.length-1;i>=0;i--){
      const z=state.book.pivots[i];
      if(z.formed!==at)break;
      const v=predict(hist,z.side,model);
      // A historical pivot belongs to the book under its original identity.
      // A different preferred origin must form independently.
      if(!v||v.zone.source!==z.time||v.formed!==at)continue;
      z.low=v.zone.low;z.high=v.zone.high;z.variant='review '+v.method;
      z.reviewSupport=v.support;
    }
  }
  function createBotState(){
    const s=scanner.createBotState();s.policyId='review-1-'+s.policyId;return s;
  }
  return {...scanner,createBotState,processMinute};
}

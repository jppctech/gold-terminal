import {study} from './policy.mjs';

// A TP probability and a valid entry are separate questions. The corrected
// execution policy publishes TP scores but they cannot cancel a valid entry.
// A strict fresh break with independent reclaim evidence can stand on its own.
export function evaluateBreak(measured,one){
  const reclaim=one.netBreak>0&&one.clearsBand===1&&one.sustain>0&&one.cleanSince===1;
  return {...measured,modelPass:measured.pass,reclaim,pass:measured.pass||reclaim};
}
export function revised(base,model,mode='revised',observe){
  if(mode!=='revised')return study(base,model,mode,observe);
  const revision={...model,id:model.id+'-revised',
    breakout:(five,one)=>evaluateBreak(model.breakout(five,one),one),
    confidence:(five,one)=>{
      const v=model.confidence(five,one);
      return {...v,modelPass:v.pass,pass:true,advisory:true};
    }};
  return study(base,revision,'combined',observe);
}

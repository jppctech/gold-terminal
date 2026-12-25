import {study} from './policy.mjs';
import {evaluateBreak} from './revised.mjs';

// Require more evidence on this pair of completed minutes only. The M5
// predictor has no write access to the scanner's rejected-side map.
export function qualify(m5,minute,one){
  const v=evaluateBreak(minute,one);
  return {...v,weakM5:!m5.pass,pass:v.reclaim||(m5.pass&&v.modelPass)};
}
export function scoped(base,fit,observe){
  return study(base,{...fit,id:fit.id+'-scoped',
    breakout:(five,one)=>qualify(fit.reaction(five),fit.breakout(five,one),one),
    confidence:(five,one)=>({...fit.confidence(five,one),advisory:true})
  },'minute',observe);
}

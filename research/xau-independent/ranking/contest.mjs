// Score only pre-existing, eligible pivots at the M5 close. The caller
// supplies the same structural feature vector as the independent model.
// No zones are moved and no extra visits are created here.
import {fields as structure} from '../../../lib/xau-structure.mjs';
export const columns=[...structure.source,'distanceSquared','intactSwing','spentSwing',
  'wideDeparture','nearDeparture','sustained','lingering','freshBreak','lateMove'];
export function features(x){
  if(x.length!==structure.source.length||!x.every(Number.isFinite))throw Error('Invalid event inputs');
  const age=x[0],intact=x[28],swing=x[10],intrusions=x[24],gap=x[16],
    departure=x[5],through=x[22],turn=x[11];
  return [...x,gap*gap,intact*swing,swing*intrusions,swing*departure,
    departure/(1+gap),x[6]*x[2],age*intrusions,turn*Math.max(0,through),
    Math.max(0,age-Math.log1p(42))].map(v=>Math.max(-3,Math.min(3,v)));
}
export function compete(base,raw,fold='all'){
  if(raw.version!==1||JSON.stringify(raw.fields)!==JSON.stringify({contest:columns})||
     !/^[a-f0-9]{64}$/.test(raw.digest))throw Error('Invalid contest model');
  const w=raw.folds[fold]?.contest?.slice();
  if(!w||w.length!==columns.length||!w.every(n=>Number.isFinite(n)&&Math.abs(n)<100))throw Error('Invalid correction');
  return Object.freeze({...base,id:base.id+'-contest-'+raw.digest.slice(0,10),
    source:x=>features(x).reduce((sum,v,i)=>sum+v*w[i],base.source(x))});
}

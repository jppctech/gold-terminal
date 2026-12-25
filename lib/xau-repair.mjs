import {compilePolicy,schema} from './xau-policy.mjs';
import {compileStyle} from './xau-style.mjs';

const finite=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&Math.abs(x)<1000);
const dot=(x,w)=>x.reduce((s,f,i)=>s+f*w[i],0);
export function compileRank(rank) {
  if(!finite(rank.weights,12)||!finite(rank.sd,12)||!rank.sd.every(x=>x>0)||!finite(rank.mean,12))
    throw Error('Invalid target ranker');
  return x=>dot(x.map((v,i)=>Math.max(-4,Math.min(4,(v-rank.mean[i])/rank.sd[i]))),rank.weights);
}
export function compileEntry(fit) {
  const n=schema.entry.length;
  if(fit?.format!==1 || JSON.stringify(fit.keys)!==JSON.stringify(schema.entry) ||
    !finite(fit.mean,n)||!finite(fit.sd,n)||!fit.sd.every(x=>x>0)||!finite(fit.weights,n)||
    !finite([fit.bias,fit.offset],2)|| ![0,1].includes(fit.offset)) throw Error('Invalid entry calibration');
  const entry=x=>{
    if(!Array.isArray(x)||x.length!==n||!x.every(Number.isFinite)||x[9]<=0) throw Error('Invalid quote features');
    const z=fit.bias-fit.offset*Math.log(x[9])+dot(x.map((v,i)=>Math.max(-3,Math.min(3,(v-fit.mean[i])/fit.sd[i]))),fit.weights);
    return 1/(1+Math.exp(-z));
  };
  if(!Array.isArray(fit.probes)||fit.probes.length<5||!fit.probes.every(([x,y])=>Number.isFinite(y)&&Math.abs(entry(x)-y)<1e-5))
    throw Error('Entry calibration parity failure');
  return entry;
}
export const residual=(prob,rr)=>Math.log(prob/(1-prob))+Math.log(rr);
export function buildPolicy(bundle,collect=false) {
  const policy=compilePolicy(bundle.artifact,bundle.templates);
  if(!bundle.rank) return policy;
  const entry=collect?policy.entry:compileEntry(bundle.calibration);
  if(bundle.rankCut!==undefined && !Number.isFinite(bundle.rankCut)) throw Error('Invalid rank cutoff');
  return Object.freeze({...policy,threshold:Object.freeze({...policy.threshold,entry:0}),entry,
    refined:true,rank:compileRank(bundle.rank),collect,style:bundle.style?compileStyle(bundle.style):undefined,
    // Use the true unrounded quote multiple. The feature vector is clipped.
    worthwhile:(prob,rr)=>collect || (bundle.rankCut===undefined ?
      prob*(1+rr)>1 : residual(prob,rr)>=bundle.rankCut)});
}

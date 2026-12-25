import {get} from './io.mjs';
import {overlap,matches} from '../refinement/engine.mjs';
export const same=(z,t)=>!!(z&&t&&z.source===t.source&&z.side===t.side);
const dot=(x,w)=>{
  if(x.length!==w.length)throw Error('Wrong feature count');
  const score=x.reduce((v,u,i)=>v+u*w[i],0);
  if(!Number.isFinite(score))throw Error('Nonfinite score');
  return score;
};
export function compile(weights=get('gpu.json')){
  const meta=get('meta.json');
  if(weights.sha!==meta.sha)throw Error('Stale feature schema');
  return function rank(hits,prior,fold,policy){
    const {src,edge,bonus,anchor}=policy;
    const i=meta.folds.indexOf(fold);
    if(i<0)throw Error('Unknown fit');
    const choices=hits.map(hit=>{
      const {time:source,side,formed}=hit.origin;
      const key={source,side,formed},inc=same(key,prior);
      const score=dot(hit.x,weights.source[i][src])+(inc?bonus:0);
      const options=hit.bands.map(band=>{
        const {x,...draw}=band;
        const preference=dot(x,weights.band[i][edge])+(inc?anchor*overlap(band,prior):0);
        return {z:{...key,...draw},band,preference};
      }).sort((a,b)=>b.preference-a.preference);
      // An accepted earlier geometry is a real option. A stronger
      // counterproposal can replace it without moving the source.
      let keepBand=false;
      if(inc&&anchor>0){
        const close=options.find(o=>overlap(o.z,prior)>=.90);
        keepBand=!close||options[0].preference-close.preference<anchor;
      }
      return {hit,score,options,inc,keepBand};
    }).sort((a,b)=>b.score-a.score);
    const best=choices[0],win=best?.options[0];
    const margin=best?best.score-(choices[1]?.score??best.score-8):0;
    const keep=prior&&(!best||(!best.inc&&margin<policy.margin)||
      (!choices.some(c=>c.inc)&&margin<policy.margin+bonus));
    if(keep||best?.keepBand)return {z:prior,choices,margin};
    return {...win,hit:best?.hit,z:win?.z??null,choices,margin};
  };
}
export function assess(res,target){
  const {z,choices}=res;
  const source=same(z,target),match=!!matches(z,target);
  const pool=choices.flatMap(c=>c.options);
  const pos=pool.findIndex(o=>matches(o.z,target))+1;
  const generated=choices.some(c=>same(c.options[0].z,target));
  return {z,source,match,pos,generated,available:!!pos,total:pool.length,margin:res.margin,
    iou:z?overlap(z,target):0};
}
export function counts(list){
  const total=k=>list.filter(v=>v[k]).length;
  return {n:list.length,source:total('source'),match:total('match'),
    custom:list.filter(v=>v.custom&&v.match).length,generated:total('generated'),available:total('available')};
}

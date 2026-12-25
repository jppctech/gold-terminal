import {vectors} from './features.mjs';

// Keep the existing source unless another has a decisive paired preference.
// A preference margin describes the drawing only. It is never a win probability.
export const margin=Math.log(2);
export function compare(pool,initial,h,fields,w){
  if(!pool.length)return {index:-1,order:[],scores:[],lead:0};
  const k=pool.indexOf(initial);
  if(k<0)throw Error('Prior outside contact pool');
  const scores=vectors(pool,h,fields).map(x=>x.reduce((v,a,i)=>v+w[i]*a,0));
  if(!scores.every(Number.isFinite))throw Error('Bad competition score');
  const order=pool.map((_,i)=>i).sort((a,b)=>scores[b]-scores[a]||a-b);
  const lead=scores[order[0]]-scores[k];
  const index=lead>margin?order[0]:k;
  return {index,order:[index,...order.filter(i=>i!==index)],scores,lead};
}
export function compile(raw,manifest,fold='all'){
  const w=raw.weights?.[manifest.names.indexOf(fold)]?.slice();
  if(raw.schema!==6||raw.digest!==manifest.digest||!w||w.length!==manifest.fields.length||
    !w.every(v=>Number.isFinite(v)&&Math.abs(v)<100))throw Error('Invalid competition fit');
  const rank=(pool,initial,h)=>compare(pool,initial,h,manifest.fields,w);
  const rerank=(pool,initial,h)=>pool.length<2?initial:pool[rank(pool,initial,h).index];
  return Object.assign(rerank,{rank,id:raw.digest.slice(0,10)+'-'+fold});
}

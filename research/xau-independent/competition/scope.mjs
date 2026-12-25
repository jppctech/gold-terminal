import {contextual,defended} from './context.mjs';
import {compile as prior} from './rank.mjs';

// A structured band has multiple supporting candles. Give its rival a
// separate close-competition check before replacing that band.
export function compile(raw,manifest,fold='all'){
  const base=prior(raw,manifest,fold);
  const w=raw.context?.[manifest.names.indexOf(fold)]?.slice();
  if(!w||w.length!==manifest.extra.length||!w.every(v=>Number.isFinite(v)&&Math.abs(v)<100))
    throw Error('Invalid competing-source fit');
  const rank=(pool,initial,h)=>{
    const original=base.rank(pool,initial,h);
    if(pool.length<2)return {...original,original:original.index};
    const k=pool.indexOf(initial),features=contextual(pool,h);
    const scores=features.map((v,i)=>{
      if(Object.keys(v).join('|')!==manifest.extra.join('|'))throw Error('Context mismatch');
      const alt=Object.values(v).reduce((v,a,j)=>v+w[j]*a,0);
      return .5*(original.scores[i]+alt);
    });
    if(!scores.every(Number.isFinite))throw Error('Bad second opinion');
    const order=pool.map((_,i)=>i).sort((a,b)=>scores[b]-scores[a]||a-b);
    const challenger=order[0],lead=scores[challenger]-scores[k];
    const supported=defended(initial.zone)&&!defended(pool[challenger].zone);
    const gate=Math.log(supported?8:2);
    const index=lead>gate?challenger:k;
    return {index,order:[index,...order.filter(i=>i!==index)],scores,lead,gate,original:original.index};
  };
  const rerank=(pool,initial,h)=>pool.length<2?initial:pool[rank(pool,initial,h).index];
  return Object.assign(rerank,{rank,id:base.id+'-context'});
}

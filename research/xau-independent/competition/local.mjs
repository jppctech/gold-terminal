import {contextual,defended} from './context.mjs';
import {compile as consensus} from './scope.mjs';

// Only local launch transitions. No dates, origin IDs or raw prices.
export const cols=['step','change','past','absorb','flipClose','tail','body','trust','pushAfter','denial',
 'held','pairedReturn','ordinary','baseDepth','shelf','pause','reclaim','miss','gap','twice'];
export const local=(xs)=>xs.map(o=>cols.map(k=>o[k]));
export function adjacent(a,b){
  return a.side===b.side&&a.time!==b.time&&Math.abs(a.time-b.time)<=600&&a.low<b.high&&a.high>b.low;
}
export function compile(raw,manifest,fold='all'){
  const base=consensus(raw,manifest,fold),w=raw.near?.[manifest.names.indexOf(fold)]?.slice();
  if(!w||w.length!==cols.length||w.some(x=>!Number.isFinite(x)||Math.abs(x)>=100))throw Error('Invalid local fit');
  const rank=(pool,initial,h)=>{
    const out=base.rank(pool,initial,h);
    if(pool.length<2)return out;
    const k=pool.indexOf(initial),s=out.scores;
    const best=s.indexOf(Math.max(...s)),v=pool[best].zone,b=initial.zone;
    const votes=local(contextual(pool,h)).map(x=>x.reduce((a,n,i)=>a+w[i]*n,0));
    let index=out.index,why='Broad consensus';
    if(!defended(b)&&defended(v)&&out.lead>Math.log(1.5)){index=best;why='Supported multi-candle alternative';}
    if(pool[index].zone.origin==='pause'&&b.origin==='swing'&&
      (!adjacent(v,b)||votes[index]-votes[k]<=Math.log(2))){
      index=k;why='Unconfirmed pause';
    }
    if(!defended(pool[index].zone)){
      const close=out.order.filter(i=>adjacent(pool[index].zone,pool[i].zone));
      const choice=close.sort((a,b)=>votes[b]-votes[a])[0];
      if(choice!=null&&votes[choice]-votes[index]>Math.log(3)){
        index=choice;why='Local launch comparison';
      }
    }
    return {...out,index,why,votes,order:[index,...out.order.filter(i=>i!==index)]};
  };
  const rerank=(pool,initial,h)=>pool.length<2?initial:pool[rank(pool,initial,h).index];
  return Object.assign(rerank,{rank,id:base.id+'-local'});
}

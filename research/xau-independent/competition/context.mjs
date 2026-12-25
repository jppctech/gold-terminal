import {describe} from './features.mjs';

const clip=x=>Math.max(-3,Math.min(3,x));
const sign=z=>z.side==='long'?1:-1;
const box=z=>z.paired||z.supportTime||z.family===3||z.variant==='Impulse shelf';
export function defended(z){return !!box(z);}
export function contextual(pool,h){
  const all=describe(pool,h);
  return pool.map(({zone:z},i)=>{
    const s=sign(z),u=z.range,j=h.findLastIndex(b=>b.time===z.time);
    const bottom=b=>s>0?b.low:-b.high,top=b=>s>0?b.high:-b.low;
    const move=b=>s*(b.close-b.open)/u;
    const [a,b,c]=h.slice(j,j+3),p=h[j-1]??a;
    const step=move(a),follow=move(b);
    const other=pool.filter((t,k)=>k!==i&&t.zone.side===z.side);
    const chain=other.some(({zone:v})=>v.paired&&v.time+300===z.time);
    const leader=other.some(({zone:v})=>v.supportTime===z.time);
    const atBase=(bottom(a)-bottom(p))/u;
    const breakUp=(s*c.close-top(a))/u,hold=Math.min(bottom(b),bottom(c))-bottom(z);
    const tails=h.slice(Math.max(0,j-4),j+3).filter(t=>t!==a&&
       Math.abs(bottom(t)-bottom(a))<.35*u&&s*t.close>=bottom(a));
    const touches=tails.filter(t=>Math.min(s*t.open,s*t.close)>bottom(a)).length;
    const pressure=Math.max(0,-move(p)),flip=Math.max(0,step)*pressure;
    const local=h.slice(Math.max(j+1,h.length-12),-1);
    const up=Math.max(...local.map(b=>top(b)));
    const clear=Math.min(...local.map(b=>bottom(b)))-top(z);
    const extra={
      pushAfter:follow+move(c),past:move(p),absorb:flip,flipClose:flip*breakUp,
      denial:Math.max(-step,0)*Math.max(0,follow+move(c)),held:hold/u,
      shelf:+defended(z),multi:+(z.family===3),chain:+chain,leader:+leader,
      ordinary:+(z.family===0),shelfWidth:+defended(z)*all[i].width,
      twice:Math.log1p(touches),baseDepth:atBase,pairedReturn:+!!z.paired*breakUp,
      gap:clear/u,run:(up-top(z))/u,
      reversalPause:+(z.origin==='pause')*pressure,pause:+(z.origin==='pause'),
      trust:Math.max(0,step)*Math.max(0,move(b)),bodyLaunch:breakUp*step
    };
    if(!Object.values(extra).every(Number.isFinite))throw Error('Invalid paired context');
    return {...all[i],...Object.fromEntries(Object.entries(extra).map(([k,v])=>[k,+clip(v).toFixed(5)]))};
  });
}

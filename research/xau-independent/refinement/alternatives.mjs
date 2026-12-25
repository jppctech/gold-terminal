// Review aids only. Search the historical base before the return. All
// candidate geometry uses the source, up to two later closes and prior bars.
// A replacement can be newer than the initially detected pivot.
import {predict,overlap,unpack,equal} from './engine.mjs';
const direction=s=>s==='long'?1:-1;
const lo=(b,s)=>s>0?b.low:-b.high;
const hi=(b,s)=>-lo(b,-s);
const body=(b,s)=>Math.min(b.open*s,b.close*s);
const limit=x=>Math.max(-3,Math.min(3,x));
const price=x=>Math.round(x*100)/100;
const distance=(b,p,s)=>Math.abs(lo(b,s)-p);
const unit=(bars,i)=>{
  const widths=bars.slice(Math.max(0,i-18),i).map(b=>b.high-b.low).sort((a,b)=>a-b);
  return widths[widths.length>>1]||.01;
};
export const inputs={
  origin:['distance','separation','depth','priorTurn','nextTurn','opposing','engulfed','impulse','away','broken',
    'width','wick','signedBody','touches','distanceToPivot','clearedSwing','proximity'],
  custom:['pair','adjacentTip','wickUnion','twoBodies','extended','nearShelf','compactPair','originWidth',
    'width','closeSize','tooWide','largeBodyTip','nearBody','wickContact','bodyContact','tipDensity','launch']
};
export function beforeReturn(row){
  const bars=row.five.filter(b=>b[0]<row.anchor).map(unpack);
  const j=bars.findIndex(o=>o.time===row.zone.source);
  if(j<2||j+2>=bars.length)throw Error('Incomplete M5 context');
  return {bars,j,side:row.zone.side};
}
export function bases({bars,j,side}){
  const s=direction(side),p=lo(bars[j],s),u=unit(bars,j),out=[];
  for(let i=Math.max(2,j-15);i<=Math.min(j+15,bars.length-3);i++){
    const b=bars[i],t=lo(b,s),after=bars[i+1],second=bars[i+2],high=hi(b,s),w=high-t;
    if(i===j||w<=.009||Math.abs(t-p)>2.5*u||second.time-bars[i-2].time!==1200||
      b.time-bars[j].time!==(i-j)*300)continue;
    const prior=bars.slice(Math.max(0,i-5),i);
    const next=bars.slice(i+1,i+3),local=prior.slice(-2).concat(next);
    const strength=(Math.max(after.close*s,second.close*s)-t)/u;
    const priorTurn=prior.slice(-2).every(o=>lo(o,s)>=t);
    const nextTurn=next.every(o=>lo(o,s)>=t);
    const opposite=+(s*(b.close-b.open)<0);
    const priorTop=Math.max(...prior.map(o=>hi(o,s)));
    const proximity=Math.min(...local.map(o=>distance(o,t,s)));
    const x=[Math.log1p(Math.abs(i-j)),Math.abs(p-t)/u,(p-t)/u,+priorTurn,+nextTurn,opposite,
      +!!(opposite&&s*after.close>=s*b.open),strength,(s*second.close-high)/u,
      +next.some(o=>o.close*s<t),w/u,(body(b,s)-t)/w,(b.close-b.open)*s/u,
      local.filter(o=>distance(o,t,s)<.22*u).length,(i-j)/8,(s*second.close-priorTop)/u,
      proximity/u].map(limit);
    out.push({i,source:b.time,x});
  }
  return out;
}
export function siblings({bars,j,side},i=j){
  const s=direction(side),b=bars[i],t=lo(b,s),h=hi(b,s),edge=body(b,s),u=unit(bars,i);
  const local=bars.slice(Math.max(0,i-5),i+3).filter(o=>o!==b&&o.time>=b.time-1500);
  const out=[];
  function add(a,d,method){
    if(d-a<.01||d-a>Math.max(2.8*u,1.5*(h-t)))return;
    const zone={side,source:b.time,low:price(s>0?a:-d),high:price(s>0?d:-a)};
    if(zone.high<=zone.low||out.some(o=>equal(o.zone,zone)))return;
    const pair=+(method==='Two candles'),tip=+(method==='Wick to wick');
    const bodySize=Math.abs(b.close-b.open)/u;
    const width=(d-a)/u;
    const x=[pair,tip,+(method==='Paired wicks'),+(method==='Body pair'),
      +(method==='Extended base'),+(method==='Neighbour body'),
      pair*(1-(h-t)/u),(t-a)/u,width,Math.abs(width-1),Math.max(0,width-1.3),
      bodySize*tip,Math.abs(d-edge)/u,local.filter(o=>Math.abs(lo(o,s)-d)<.15*u).length,
      local.filter(o=>Math.abs(body(o,s)-d)<.15*u).length,
      local.filter(o=>lo(o,s)>=a-.08*u&&lo(o,s)<=d+.05*u).length,
      (s*bars[i+2].close-d)/u].map(limit);
    out.push({zone,method,x});
  }
  for(const o of local){
    const q=lo(o,s),top=hi(o,s),inner=body(o,s);
    if(q>h+.25*u||q<t-u)continue;
    if(Math.abs(o.time-b.time)===300){
      add(Math.min(t,q),Math.max(h,top),'Two candles');
      add(Math.min(t,q),Math.max(-body(o,-s),-body(b,-s)),'Body pair');
      add(Math.min(t,q),Math.max(edge,inner),'Paired wicks');
    }
    if(q>t)add(t,q,'Wick to wick');
    if(q<t)add(q,edge,'Extended base');
    if(inner>t)add(t,inner,'Neighbour body');
  }
  return out;
}
export function best(pool,w){
  let option=null,score=-Infinity;
  for(const row of pool){
    const dot=row.x.reduce((sum,x,i)=>sum+x*w[i],0);
    if(dot>score){option=row;score=dot;}
  }
  return option;
}
export function compareOptions(row,model,weights){
  const ctx=beforeReturn(row),{bars,side,j}=ctx;
  const primary=predict(bars.slice(0,j+3),side,model);
  if(!primary||primary.formed>row.anchor)throw Error('Invalid formation for '+row.name);
  const alt=best(bases(ctx),weights.origin);
  let other=null;
  if(alt){
    const v=predict(bars.slice(0,alt.i+3),side,model);
    if(v&&v.formed<=row.anchor&&v.zone.source!==primary.zone.source)other=v.zone;
  }
  const pool=siblings(ctx).filter(o=>overlap(o.zone,primary.zone)<.9);
  const custom=best(pool,weights.custom);
  return {primary,other,custom:custom?{method:custom.method,zone:custom.zone}:null};
}

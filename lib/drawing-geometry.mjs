import {position} from './market.mjs';
const isPosition = d => ['long','short'].includes(d.type);
const validPoint = p => p && Number.isSafeInteger(p.time) && p.time > 0 && Number.isFinite(p.price) && p.price > 0;
export function drawingHandles(d) {
 const [a,b,z]=d.points;
 if(d.type==='box' && b){
  const left=Math.min(a.time,b.time),right=Math.max(a.time,b.time),top=Math.max(a.price,b.price),bottom=Math.min(a.price,b.price),mid=Math.round((left+right)/2),middle=(top+bottom)/2;
  return [['nw',left,top],['n',mid,top],['ne',right,top],['e',right,middle],['se',right,bottom],['s',mid,bottom],['sw',left,bottom],['w',left,middle]].map(([key,time,price])=>({key,time,price}));
 }
 if(isPosition(d)&&z){const end=Math.max(b.time,z.time);return [{key:'entry',...a},{key:'target',time:a.time,price:z.price},{key:'stop',time:a.time,price:b.price},{key:'width',time:end,price:a.price}];}
 return d.points.map((p,i)=>({key:String(i),...p}));
}
export function resizeDrawing(d,key,p,minPrice=.01){
 if(!validPoint(p))return d.points;
 const [a,b,z]=d.points;
 if(d.type==='box'&&b){let left=Math.min(a.time,b.time),right=Math.max(a.time,b.time),top=Math.max(a.price,b.price),bottom=Math.min(a.price,b.price);if(key.includes('w'))left=Math.min(p.time,right-1);if(key.includes('e'))right=Math.max(p.time,left+1);if(key.includes('n'))top=Math.max(p.price,bottom+minPrice);if(key.includes('s'))bottom=Math.min(p.price,top-minPrice);return [{time:left,price:top},{time:right,price:bottom}];}
 if(isPosition(d)&&z){const end=Math.max(b.time,z.time),sign=d.type==='long'?1:-1;let points;
  if(key==='width')points=[a,{...b,time:Math.max(a.time+1,p.time)},{...z,time:Math.max(a.time+1,p.time)}];
  if(key==='entry'){const price=Math.min(Math.max(p.price,Math.min(b.price,z.price)+minPrice),Math.max(b.price,z.price)-minPrice);points=[{time:Math.min(p.time,end-1),price},{...b,time:end},{...z,time:end}];}
  if(key==='stop')points=[a,{time:end,price:sign===1?Math.min(p.price,a.price-minPrice):Math.max(p.price,a.price+minPrice)},{...z,time:end}];
  if(key==='target')points=[a,{...b,time:end},{time:end,price:sign===1?Math.max(p.price,a.price+minPrice):Math.min(p.price,a.price-minPrice)}];
  return points?.every(validPoint)&&position(d.type,...points.map(x=>x.price))?points:d.points;
 }
 return d.points.map((v,i)=>String(i)===key?p:v);
}
export function moveDrawing(d,dt,dp,digits=2){const scale=10**Math.max(0,Math.min(6,digits));const points=d.points.map(p=>({time:p.time+Math.round(dt),price:Math.round((p.price+dp)*scale)/scale}));return points.every(validPoint)&&(!isPosition(d)||position(d.type,...points.map(p=>p.price)))?points:d.points;}
export function positionMetrics(d,fallbackBudget=10){if(!isPosition(d))return null;const [a,b,z]=d.points;if(!z)return null;const p=position(d.type,a.price,b.price,z.price);if(!p)return null;const budget=Number.isFinite(d.riskBudget)&&d.riskBudget>0?d.riskBudget:Math.max(0,Number(fallbackBudget)||0),qty=budget/p.risk;return {...p,budget,qty,profit:qty*p.reward,loss:budget,targetPct:p.reward/a.price*100,stopPct:p.risk/a.price*100};}
export function pointsEqual(a,b){return a.length===b.length&&a.every((p,i)=>p.time===b[i].time&&p.price===b[i].price);}

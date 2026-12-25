import {fields as base} from '../../../lib/xau-structure.mjs';
export const obstacleFields=['bias',...base.target.slice(2,15),'inLeg','legEnd','new','swing','untestedPeak','brokenRank',
  'twoSided','weakSide','fastTest','failedBreak','rejection','launchRatio','recentHigh','spent','localPeak','earlyPeak','smallSpan'];
export const resultFields=['bias','recovery','wick','pressure','direction','impulse','first','swing','departure','untouched',
  'sweep','extent','width','legEnd','height','defended','clear','alignment','prior','firstLaunch'];
const clip=v=>Math.min(3,Math.max(-3,v));
export function obstacle(x){
  const [,,age,height,left,right,rank,after,clear,room,quick,wick,size,count,edge,inLeg,peak]=x;
  return [1,...x.slice(2,15),inLeg,peak,x[27],clear*height,clear*peak,(1-clear)*rank,
    left*right,Math.abs(left-right),quick/(1+age),Math.min(0,room),wick*rank,quick/(.2+size),
    rank/(1+age),count*age,height*rank,peak*quick,Math.max(0,1-height)].map(clip);
}
export function tradeFeatures(t,row){
  const x=t.x,a=row?.x;
  return [1,t.recovery,t.wick,t.pressure,t.outlook,x[22],x[2],x[10],x[5],x[28],+t.swept,x[16],
    (t.zone.high-t.zone.low)/t.zone.range,a?.[16]??0,a?.[3]??0,a?.[13]??0,a?.[8]??1,
    x[4],x[7],x[26]].map(clip);
}
// Select an existing swing before seeing a quote or a stop. Never search
// for the first price that would meet a required reward multiple.
export function teacher(x){
  const [,,age,height,left,right,rank,,clear,,fast,,,,edge,inLeg,peak]=x;
  return 2.8*peak+1.1*inLeg+1.2*height+.55*rank+fast*.4-.15*age+clear*3+.4*edge;
}
// Measure response on the original chart side. These labels never feed
// the event on which they were measured. Exclude gaps and ambiguous OHLC.
export function outcome(data,index,side,price,u){
  const s=side==='long'?1:-1;
  let touched=false;
  for(let j=index+1;j<=index+90;j++){
    const row=data[j];
    if(!row||row.time!==data[j-1].time+60)return null;
    const b=row.bar,hi=s===1?b.high:-b.low,lo=s===1?b.low:-b.high;
    const broken=hi>=s*price+.35*u,held=lo<=s*price-u;
    if(!touched){
      if(hi<s*price)continue;
      touched=true;
      if(broken)return held?null:0;
      if(s*b.close<=s*price-u)return 1;
      // A wick on the first contact bar has unknown order.
      if(held)return null;
    }else if(broken||held)return broken&&held?null:+held;
  }
  return null;
}

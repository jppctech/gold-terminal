// A different candle ID must not disguise the same failed price area.
export function intersects(a,b){
  if(a.side!==b.side)return false;
  if(a.time===b.time)return true;
  const part=Math.min(b.high,a.high)-Math.max(b.low,a.low);
  return part>0 && part>=.5*Math.min(a.high-a.low,b.high-b.low)-1e-9;
}
export function record(memory,trade){
  if(trade?.result!=='loss'||!Number.isFinite(trade.r)||trade.r>=0)return;
  const {side,time,low,high}=trade.zone;
  if(!(high>low)||!(time<trade.exitTime))throw Error('Bad stopped zone');
  memory.push({side,time,low,high,exit:trade.exitTime,age:0,away:null,previousAway:null});
}
export function advanceLosses(memory,bar){
  for(let i=memory.length-1;i>=0;i--){
    const m=memory[i];
    if(bar.time<m.exit)continue;
    m.age++;
    if(m.age>432&&bar.time-m.time>36*3600){memory.splice(i,1);continue}
    if(m.side==='long'?bar.low>m.high:bar.high<m.low){
      m.previousAway=m.away;m.away=bar.time+300;
    }
  }
}
export function blocked(memory,z,anchor){
  if(!z)return null;
  for(const m of memory){
    if(!intersects(m,z))continue;
    if(z.time===m.time)return {why:'Stopped origin',m};
    if(z.time<m.exit)return {why:'Overlapping pre-loss base',m};
    const away=m.away>anchor?m.previousAway:m.away;
    if(away===null||away<=z.time+300||away>anchor||z.formed>anchor)return {why:'Needs completed departure',m};
  }
  return null;
}

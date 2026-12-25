import {belowDemand} from './trap.mjs';

// Standalone research overlay. Retain a defended base as context across a
// session break, never carry an order, active test or confirmation across it.
const median=v=>[...v].sort((a,b)=>a-b)[v.length>>1];
const continuous=xs=>xs.every((v,i)=>!i||v.time===xs[i-1].time+300);
export function carryDemand(history){
  const zones=[];
  const h=history.slice(-432); // 36 hours of observed M5 bars
  for(let i=12;i<h.length-4;i++){
    const window=h.slice(i,i+5);
    if(!continuous(window))continue;
    const [a,b,c,p,q]=window;
    const unit=median(h.slice(i-12,i).map(o=>o.high-o.low));
    if(!(unit>0&&a.low<b.low&&c.low<b.low&&Math.abs(c.low-a.low)<=.25*unit))continue;
    const low=Math.min(a.low,c.low),high=median([a.high,b.high,c.high]);
    const lid=Math.max(a.high,b.high,c.high);
    if(!(p.close>lid&&q.close>p.close&&q.close-lid>=unit&&p.low>=low&&q.low>=low))continue;
    // Test whether the last completed session left demand intact. Do not infer
    // continuous prices through missing time or use Monday to redraw Friday.
    let j=i+5;
    while(j<h.length&&h[j].time===h[j-1].time+300)j++;
    if(j>=h.length||h[j].time-h[j-1].time<3600||h.slice(i+5,j).some(o=>o.close<low))continue;
    zones.push({side:'long',time:a.time,second:c.time,formed:q.time+300,low,high,returnStart:h[j].time});
  }
  return zones;
}

export function trapSignals(history,minutes,now){
  const h=history.filter(b=>b.time+300<=now);
  if(h.length<5)return [];
  const b=h.at(-1),recent=h.slice(-6),out=[];
  if(!continuous(recent))return out;
  for(const zone of carryDemand(h)){
    // A previously visited floor lost after a bounce, followed by a lower
    // rejected low and a separate fresh minute. Never assume who was long.
    const prior=recent.slice(0,-2);
    if(!prior.some(o=>o.time>=zone.returnStart&&o.low<=zone.high&&o.close>=zone.low))continue;
    const signal=belowDemand(zone,h.at(-2),b,minutes.filter(m=>m.time>=b.time+300),now);
    if(signal)out.push({zone,signal});
  }
  return out;
}

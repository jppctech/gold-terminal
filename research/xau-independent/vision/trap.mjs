import {canEnter,rules} from '../../../lib/xau-zone-bot.mjs';

// A research interpretation of Trade 44. Keep the parent zone, the completed
// rejection and the post-rejection M1 reference separate. No paper orders.
export function belowDemand(zone,previous,rejection,minutes,now){
  const b=rejection;
  if(![zone.low,zone.high,previous.time,previous.low,previous.close,b.time,b.low,b.high,b.close,b.open,now].every(Number.isFinite) ||
     zone.low>=zone.high || previous.time+300!==b.time || b.time%300 ||
     previous.close>=zone.low || b.high>=zone.low || b.low>=previous.low ||
     b.close<=previous.low || b.close>b.high || Math.min(b.open,b.close)<=b.low) return null;
  let expected=b.time+300;
  for(const [i,m] of minutes.entries()){
    if(m.time!==expected || m.time+60>now || !canEnter(m.time+60) ||
       ![m.low,m.high,m.open,m.close].every(Number.isFinite) ||
       m.low<=b.low || m.close>=zone.low || m.high<Math.max(m.open,m.close) ||
       m.low>Math.min(m.open,m.close))return null;
    if(m.close>b.high && m.close>m.open){
      return {kind:'fixed-M5-high-below-demand',reference:b.high,minute:i+1,confirmed:m.time+60,
        close:m.close,rolling:i>0&&m.close>minutes[i-1].high,studyOnly:true};
    }
    expected+=60;
  }
  return null;
}
export function checkLong(signal,quote,sl,tp){
  if(!signal || ![signal.confirmed,quote?.time,quote?.bid,quote?.ask,sl,tp].every(Number.isFinite) ||
    quote.time<signal.confirmed || quote.time>=signal.confirmed+60 || !canEnter(quote.time) ||
    quote.ask<quote.bid || quote.bid<=signal.reference || sl>=quote.bid || tp<=quote.ask)return null;
  const risk=(quote.ask-sl)*rules.lot*rules.contract,rr=(tp-quote.ask)/(quote.ask-sl);
  return {risk,rr,passesRisk:risk<=rules.maxRisk && rr>=rules.minR,studyOnly:true};
}

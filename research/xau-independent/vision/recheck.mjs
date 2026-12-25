import {belowDemand,checkLong} from './trap.mjs';
import {canEnter} from '../../../lib/xau-zone-bot.mjs';

// Separate from the initial-signal experiment. Re-evaluate only on a fresh
// close. A later quote cannot rescue the same expired or stale confirmation.
export function followUp({zone,prior,rejection,minutes,quotes,now,sl,tp,lag=2}){
  if(!Number.isFinite(lag)||lag<0||lag>=60)throw Error('Invalid quote delay');
  const first=belowDemand(zone,prior,rejection,minutes,now);
  const events=[];
  if(!first)return events;
  let last=-Infinity;
  for(const q of quotes){
    if(!Number.isFinite(q.time)||q.time<last)throw Error('Quote order');
    last=q.time;
  }
  let expected=first.confirmed;
  for(const [i,b] of minutes.entries()){
    const t=b.time+60;
    if(i<first.minute-1)continue;
    if(t!==expected||t>now||!canEnter(t)||b.low<=rejection.low||b.close>=zone.low||
       ![b.open,b.high,b.low,b.close].every(Number.isFinite)||b.low>Math.min(b.open,b.close)||
       b.high<Math.max(b.open,b.close)||t>rejection.time+600)break;
    expected=t+60;
    // A second consecutive green close above the same high must also
    // improve the previous close. Never change the original reference.
    if(b.close<=b.open||b.close<=first.reference||
       (t>first.confirmed&&b.close<=minutes[i-1].close))continue;
    const q=quotes.find(v=>v.time>=t+lag&&v.time<t+60&&v.time<=now);
    if(!q){events.push({confirmed:t,status:'no quote'});break;}
    const s={...first,confirmed:t,minute:i+1,close:b.close};
    const check=checkLong(s,q,sl,tp);
    const status=q.ask>=zone.low?'outside early window':
      !check?'quote failed':check.passesRisk?'valid study quote':'risk or reward failed';
    events.push({confirmed:t,minute:i+1,close:b.close,reference:first.reference,quote:q,check,status});
    if(status!=='quote failed'||q.bid<=rejection.low)break;
  }
  return events;
}

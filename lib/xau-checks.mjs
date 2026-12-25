import { canEnter, rules } from './xau-zone-bot.mjs';

// Measured at the common executable quote. A drawing or a hindsight winner
// cannot override paper eligibility. Missing quotes cannot contribute a win.
export function referencePlan(e) {
  const t=e.taught, q=t.quote, side=e.side==='long'?1:-1;
  if(e.event==='miss') return {reason:'No contact with the original zone'};
  if(!t.clock) return {reason:'No verified confirmation'};
  if(!canEnter(t.clock)) return {reason:'Outside paper hours'};
  if(e.trigger) return {reason:'Special journal trigger'};
  if(!q || !canEnter(q.time) || q.time<t.clock || q.time>=t.clock+60) return {reason:'No fresh archived quote'};
  if(!Number.isFinite(e.sl) || !Number.isFinite(e.tp)) return {reason:'Incomplete drawing'};
  const cost=side*(t.price-e.sl), distance=side*(e.tp-t.price);
  if(cost<=q.ask-q.bid || distance<=0) return {reason:'Quote outside plan'};
  const risk=cost*rules.contract*rules.lot, rr=distance/cost;
  const budget=risk>rules.maxRisk+1e-9, reward=rr+1e-10<rules.minR;
  const reason=budget ? (reward?'Risk and reward limits':'Risk limit') : reward?'Reward limit':'Within quote limits';
  return {risk,rr,reason,eligible:!budget&&!reward};
}
export function journalCheck(reviews, name) {
  const primary=reviews.filter(e=>e.primary);
  const drawn=primary.filter(e=>e.kind==='drawing' || e.kind==='chart test');
  const eligible=primary.filter(e=>e.zoneLabel===1 && referencePlan(e).eligible);
  const missedBoxes=drawn.filter(e=>!e[name]?.pass).map(e=>e.id);
  const missedEntries=eligible.filter(e=>!e[name]?.matchedEntry).map(e=>e.id);
  const badEntries=reviews.filter(e=>e.zoneLabel===0 && e[name]?.matchedSignal && e[name]?.position).map(e=>e.id);
  const extra=primary.filter(e=>e[name]?.position && !e[name]?.matchedEntry).map(e=>e.id);
  return {drawn:drawn.length,eligible:eligible.length,missedBoxes,missedEntries,badEntries,extra,
    passed:drawn.length>0 && eligible.length>0 && !missedBoxes.length && !missedEntries.length &&
      !badEntries.length && !extra.length};
}

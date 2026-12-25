// Compare the predictions on identical resolved entries. Never compare
// a filtered model's AUC to another model's differently selected sample.
export function evaluateScores(ledger,baseRate){
  const resolved=ledger.filter(t=>Number.isFinite(t.r));
  const winners=resolved.filter(t=>t.r>0),losers=resolved.filter(t=>t.r<=0);
  const mean=f=>resolved.reduce((sum,t)=>sum+f(t),0)/resolved.length;
  function auc(f){
    if(!winners.length||!losers.length)return null;
    let pairs=0;
    for(const w of winners)for(const l of losers)pairs+=f(w)>f(l) ? 1 : f(w)===f(l) ? 0.5 : 0;
    return pairs/(winners.length*losers.length);
  }
  const target=t=>t.confirmation.confidence.score;
  return {n:resolved.length,winRate:winners.length/resolved.length,mean:mean(target),
    old:auc(t=>t.oldScore),reaction:auc(t=>t.confirmation.m5.score),
    breakout:auc(t=>t.confirmation.minute.score),confidence:auc(target),
    brier:mean(t=>(target(t)-Number(t.r>0))**2),
    constant:mean(t=>(baseRate-Number(t.r>0))**2)};
}

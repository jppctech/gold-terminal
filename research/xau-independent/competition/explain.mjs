// Diagnostic replay only. Confirm the full ledger stayed identical before using the explanations.
import assert from 'node:assert/strict';
import {play,stamp} from '../../xau-coach/tape.mjs';
import {audit} from './market.mjs';
import {get,save} from './io.mjs';
import {lock,windows} from './lock.mjs';
import {bot} from './bot.mjs';
const f=get('freeze.json'),sig=lock(),traces=[];
for(const month of windows){
  const dates=Object.keys(f.quotes).filter(x=>x.startsWith(month));
  const prior=get('market-'+month+'.json');
  assert.equal(prior.signature,sig);
  const ticks=m=>prior.runs.find(t=>t.mode===m&&t.feed==='ticks');
  const key=t=>[t.entryTime,t.side,t.source,t.sl,t.tp,t.r].join('/');
  const affected=new Set();
  for(const [m,n] of [['R5c','R6'],['R6','R5c']]){
    const has=new Set(ticks(n).ledger.map(key));
    for(const t of ticks(m).ledger)if(!has.has(key(t)))affected.add(stamp(t.entryTime).slice(0,10));
  }
  const fmt=z=>z?[stamp(z.time),z.side,z.low,z.high,z.variant]:null;
  for(const mode of ['R5c','R6']){
    const log=[];
    const record=(t,e)=>{if(affected.has(stamp(t).slice(0,10)))log.push([stamp(t),...e]);};
    const model=bot(mode,0,undefined,(a,b)=>record(a.bar.time,['changed',fmt(a.zone),fmt(b.zone)]));
    const inspect={...model,processMinute(s,b,opts){
      const prev=s.lastDecision,p=s.pending;
      if(opts.live&&b.time%300===240){
        record(b.time,['state',fmt(p?.zone),p?.anchorTime?stamp(p.anchorTime):null,!!p?.retry,
          [...s.vetoed.values()].map(fmt),s.dayCount,s.halted,!!s.position]);
      }
      model.processMinute(s,b,opts);
      if(!opts.live)return;
      if(s.pending&&s.pending!==p)record(b.time,['armed',fmt(s.pending.zone),s.pending.target.price]);
      else if(s.lastDecision!==prev)record(b.time,['decision',s.lastDecision]);
    }};
    const {trades}=play(dates,{bot:inspect,lag:f.lag,configure:s=>{s.frozen=structuredClone(s.model);},
      observe:(ord,q,s)=>record(q.time,['quote',fmt(ord.zone),s.lastDecision])});
    assert.deepEqual(JSON.parse(JSON.stringify(audit(trades,mode,true))),ticks(mode).ledger);
    traces.push({month,mode,log});
  }
}
save('trace.json',{sig,traces});
console.log('All six month-policy ledgers reproduced exactly.');

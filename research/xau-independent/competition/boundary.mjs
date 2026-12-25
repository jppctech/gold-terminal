import assert from 'node:assert/strict';
import {get,save,digest} from './io.mjs';
import {lock,windows,modes,bytes} from './lock.mjs';
import {bot} from './bot.mjs';
import {audit} from './market.mjs';
import {clock,play,summary} from '../../xau-coach/tape.mjs';

// The quote archive uses broker calendar days. Re-run May from UTC midnight
// to exclude the April warm-up included in its first file.
const signature=lock(),f=get('freeze.json'),m=windows[0],cut=Date.parse(m+'-01T00:00Z')/1000;
const dates=Object.keys(f.quotes).filter(d=>d.startsWith(m));
for(const d of dates)assert.equal(digest(bytes(d)),f.quotes[d]);
const raw=bytes(dates[0]),start=clock.toUtc(cut-7200),runs=[];
let warm=0;
for(let i=10+raw.readUInt16LE(8);i<raw.length&&start+raw.readInt32LE(i)/1000<cut;i+=13)warm++;
for(const mode of modes){
  const base=bot(mode);let ignored=0;
  const trimmed={...base,processMinute(s,b,opts){
    if(b.time<cut){ignored++;return;}
    return base.processMinute(s,b,opts);
  }};
  const {trades,stats}=play(dates,{bot:trimmed,lag:f.lag,configure:s=>{s.frozen=structuredClone(s.model);}});
  const ledger=audit(trades,mode,true);
  assert(ledger.every(t=>t.source>=cut&&t.targetTime>=cut));
  const before=get('market-'+m+'.json').runs.find(r=>r.mode===mode&&r.feed==='ticks');
  const full=JSON.parse(JSON.stringify(ledger)),same=JSON.stringify(full)===JSON.stringify(before.ledger);
  const fields=t=>[t.entryTime,t.side,t.entry,t.sl,t.tp,t.source,t.r];
  const equalTrades=JSON.stringify(full.map(fields))===JSON.stringify(before.ledger.map(fields));
  runs.push({mode,ignored,ledger,same,equalTrades,metrics:summary(ledger),ticks:stats.ticks-warm});
  console.log(mode,ignored,warm,same,equalTrades,summary(ledger).netR);
}
save('boundary.json',{signature,cut,warm,runs});

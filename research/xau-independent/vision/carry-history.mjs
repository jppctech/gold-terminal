import {epoch,stamp} from '../../xau-coach/tape.mjs';
import {bars} from '../journal.mjs';
import {trapSignals} from './carry.mjs';
import {canEnter} from '../../../lib/xau-zone-bot.mjs';
import {save} from './io.mjs';

// Historical frequency and adverse controls. No synthetic fills or spread.
const data=bars('5m',epoch('2024-12-22 00:00'),epoch('2026-12-16 23:55'));
const ledger=[];
let scans=0,tests=0;
for(let i=432;i<data.length;i++){
  const b=data[i],prev=data[i-1];
  if(b.time<epoch('2025-01-01 00:00')||!canEnter(b.time+300))continue;
  scans++;
  if(!(b.low<prev.low&&b.close>prev.low&&Math.min(b.open,b.close)>b.low))continue;
  // A sub-zone M5 high means a prior bar must have closed higher than that high.
  if(!data.slice(i-5,i-1).some(v=>v.close>b.high))continue;
  tests++;
  const m=bars('1m',b.time+300,b.time+540);
  const events=trapSignals(data.slice(i-431,i+1),m,b.time+599);
  // The fifth minute coincides with the next M5 close and is deliberately
  // excluded from this study of earlier signals.
  if(!events.length)continue;
  const out=events[0];
  const next=bars('1m',out.signal.confirmed,out.signal.confirmed+59*60);
  let result='unresolved',reclaim='pending';
  for(const [k,v] of next.entries()){
    if(v.time!==out.signal.confirmed+60*k){result='gap';break;}
    if(v.high>=out.zone.high&&v.low<=b.low){result='ambiguous';break;}
    if(v.low<=b.low){result='low first';break;}
    if(v.high>=out.zone.high){result='upper edge first';break;}
    if(v.close>=out.zone.low)reclaim='inside';
  }
  ledger.push({start:stamp(b.time),bar:b,alternatives:events.length,signal:out.signal,zone:out.zone,reclaim,result});
}
const counts=Object.entries(Object.groupBy(ledger,t=>t.result)).map(([key,r])=>[key,r.length]);
const stats={scans,tests,events:ledger.length,multiple:ledger.filter(o=>o.alternatives>1).length,counts};
console.log(stats);save('carry-history.json',{stats,ledger});

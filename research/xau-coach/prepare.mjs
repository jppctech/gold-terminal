import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { lessons } from './lessons.mjs';
import { days, play, summary } from './tape.mjs';
import { windows, readWindow, run } from '../xau-trade-journal/october-audit/replay.mjs';
import { advanceStructure } from '../../lib/xau-zones.mjs';
import { zoneKeys, entryKeys } from '../../lib/xau-coach.mjs';
import * as bot from '../../lib/xau-zone-bot.mjs';

const save=(f,x)=>writeFileSync(new URL(f,import.meta.url),JSON.stringify(x,null,2)+'\n');
const bundle={zone:{keys:zoneKeys},entry:{keys:entryKeys}};
const stats={};
function rows(samples,keys) {
  return samples.map(({x,y,weight=1})=>{
    assert.equal(x.length,keys.length);
    assert.ok([0,1].includes(y) && x.every(Number.isFinite) && weight>0);
    return [y,+weight.toFixed(5),...x.map(n=>+n.toFixed(4))];
  });
}
function enter(trades) {
  return trades.filter(t=>Number.isFinite(t.r)).map(t=>({x:t.entryInputs,y:Number(t.result==='win')}));
}
const {manifest,train,library}=await lessons();
save('case-index.json',manifest);
bundle.zone.review=rows(train,zoneKeys);
const audit=[];
for(const w of windows) {
  const data=readWindow(w);
  const replay=run(data,{bot,structure:advanceStructure,distinctQuote:true});
  audit.push(...replay.trades);
}
// Only executed, verified trades following the repaired logic are examples
// for the entry model. Skips never turn into fake losses or winners.
bundle.entry.review=rows(enter(audit),entryKeys);
for(const [split,first,until] of [['fit','2025-05-27','2026-06-01'],['validation','2026-06-01','2026-08-01']]) {
  const dates=days.filter(d=>d>=first && d<until);
  const {trades,zones,stats:s}=play(dates,{collect:true});
  bundle.zone[split]=rows(zones,zoneKeys);
  bundle.entry[split]=rows(enter(trades),entryKeys);
  stats[split]={first:dates[0],last:dates.at(-1),days:dates.length,...s,zones:zones.length,entries:summary(trades)};
}
const raw=gzipSync(JSON.stringify(bundle),{level:9});
const digest=createHash('sha256').update(raw).digest('hex');
writeFileSync(new URL('features.json.gz',import.meta.url),raw);
stats.review={cases:42,records:manifest.length,zone:train.length,entry:summary(audit)};
save('training-set.json',{digest,bytes:raw.length,...stats});
// The install step checks this file against the actual downloaded weights.
// Building a new dataset alone must not replace the live reference library.
save('library.json',{digest,lessons:library,training:{
  zones:stats.fit.zones,entries:stats.fit.entries.n,days:stats.fit.days,
  cases:stats.review.cases,reviewZones:train.length,reviewEntries:stats.review.entry.n
},examples:manifest.filter(row=>row.id.startsWith('audit-')).map(row=>({
  ...row,kept:audit.some(trade=>trade.confirmed===Date.parse(row.confirmed.replace(' ','T')+':00+05:30')/1000 &&
    trade.side===row.side && trade.zone.low===row.low && trade.zone.high===row.high)
}))});
console.log(digest,raw.length,stats.review,stats.fit.entries,stats.validation.entries);

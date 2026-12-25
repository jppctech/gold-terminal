import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { play,days,stamp,summary } from './tape.mjs';
import { windows,readWindow,run } from '../xau-trade-journal/october-audit/replay.mjs';
import * as base from '../xau-trade-journal/october-audit/baseline/lib/xau-zone-bot.mjs';
import * as bot from '../../lib/xau-zone-bot.mjs';
import { advanceStructure } from '../../lib/xau-zones.mjs';
import { compileCoach,attachCoach } from '../../lib/xau-coach-model.mjs';
const file=name=>new URL(name,import.meta.url);
const exportData=JSON.parse(readFileSync(file('../../lib/xau-coach-reviewed.json')));
const data=readFileSync(file('features.json.gz'));
assert.equal(exportData.digest,createHash('sha256').update(data).digest('hex'));
const coach=compileCoach(exportData);
const raw=JSON.parse(gunzipSync(data));
const parity={};
for (const k of ['zone','entry']) {
  const probes=exportData.heads[k].probes;
  const diffs=probes.map((p,i)=>Math.abs(p-coach[k].score(raw[k].validation[i].slice(2))));
  parity[k]=Math.max(...diffs);
  assert.ok(parity[k]<1e-6);
}
const testing=days.filter(d=>d>='2026-08-01'&&d<'2026-10-01');
const runs=[], records=[];
const round=v=>Number.isFinite(v)?+v.toFixed(4):null;
function record(set,name,lag,trades) {
  runs.push({set,name,lag,...summary(trades)});
  for(const t of trades) records.push({set,name,lag,confirmed:stamp(t.confirmed),side:t.side,minute:t.minute,
    low:t.zone.low,high:t.zone.high,entry:t.entry,stop:round(t.sl),target:t.tp,exit:t.exit,
    result:t.result,r:round(t.r),usd:t.pnl,score:t.score,zone:round(t.assessment?.zoneScore),
    entryModel:round(t.assessment?.entryScore),below:t.assessment?.below});
}
const models={original:{bot:base},repaired:{bot},historical:{bot},coached:{bot},shadow:{bot}};
for(const name of ['historical','coached','shadow']) {
  const c=compileCoach(exportData,{version:name==='historical'?'history':'coached',mode:name==='shadow'?'shadow':'candidate'});
  models[name].configure=s=>attachCoach(s,c);
}
let count;
const delays = new Map();
for (const lag of [2000,100]) {
  const ledgers={};
  for(const [name,opts] of Object.entries(models)) {
    const {trades,stats}=play(testing,{...opts,lag});
    if(name==='repaired') delays.set(lag,trades);
    count=stats.ticks;
    record('Aug-Sep',name,lag,trades);
    ledgers[name]=trades.map(t=>[t.id,t.entryTime,t.exitTime,t.pnl]);
  }
  assert.deepEqual(ledgers.repaired,ledgers.shadow);
}
// Sensitivity study only. We do not choose a delay or tune a cutoff here.
for(const lag of [250,500,1000,4000]) {
  const {trades}=play(testing,{bot,lag});
  delays.set(lag,trades);
  record('Aug-Sep','repaired',lag,trades);
}
const sensitivity=[...delays].sort(([a],[b])=>a-b).map(([lag,trades])=>({lag,...summary(trades)}));
const matched = [100,2000].map(lag=>{
  const other=new Set(delays.get(lag===100?2000:100).map(t=>t.id));
  const trades=delays.get(lag);
  assert.equal(new Set(trades.map(t=>t.id)).size,trades.length);
  return {lag,shared:summary(trades.filter(t=>other.has(t.id))),distinct:summary(trades.filter(t=>!other.has(t.id)))};
});
const charts=windows.map(readWindow);
const details=[];
for(const lag of [2000,100]) {
  function screen(data,options={}) {
    const replay=run(data,{delay:lag,distinctQuote:true,...options});
    for (const tr of replay.trades) assert.ok(tr.entryTime*1000>data.firstBids.get(tr.confirmed));
    return replay;
  }
  const original=charts.flatMap(data=>screen(data).trades);
  const revised=charts.map(data=>screen(data,{bot,structure:advanceStructure}));
  const trades=revised.flatMap(r=>r.trades);
  record('screens', 'original',lag,original);
  record('screens', 'repaired',lag,trades);
  for(const old of original) {
    const revisedOrder=revised.flatMap(r=>r.tests).find(e=>e.order?.confirmed===old.confirmed && e.zone.id===old.zone.id);
    const newTrade=trades.find(t=>t.id===old.id);
    details.push({lag,at:stamp(old.confirmed),side:old.side,low:old.zone.low,high:old.zone.high,
      entry:old.entry,stop:round(old.sl),target:old.tp,before:old.pnl,
      decision:newTrade?.result??(old.features.weak?'Weak 5m rejection':revisedOrder?.status??'Different selection'),
      after:newTrade?.pnl,nearer:revisedOrder?.order?.target.price});
  }
}
console.table(runs);
const out={days:testing.length,first:testing[0],last:testing.at(-1),ticks:count,parity,runs,details,sensitivity,matched};
writeFileSync(file('comparison.json'),JSON.stringify(out,null,2)+'\n');
const keys=Object.keys(records[0]);
writeFileSync(file('trades.csv'),[keys,...records.map(row=>keys.map(k=>row[k]))].map(x=>x.join(',')).join('\n')+'\n');

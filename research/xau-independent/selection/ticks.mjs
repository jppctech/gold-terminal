// The same scanner, entry engine, archived quotes and safety rules.
// Only the score of an already available M5 retest changes.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {clock,days,stamp,play,summary} from '../../xau-coach/tape.mjs';
import {bars,cases,file,read as local,group,eligible} from '../journal.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {matchZone} from '../../../lib/xau-policy.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {read,fitted} from '../ranking/io.mjs';
import {compile as rank} from '../ranking/rank.mjs';
import {customScanner} from '../ranking/scanner.mjs';
import {get,save} from './io.mjs';
import {compile} from './model.mjs';
import {scanner} from './scanner.mjs';
const base=local('weights.json'),raw=fitted('gpu.json'),geometry=rank(raw),fresh=get('gpu.json');
assert.equal(fresh.digest,get('manifest.json').digest);
function build(fold,mode){
  const model=compileIndependent(base,fold);
  return mode==='r3'?customScanner(model,geometry):scanner(model,geometry,compile(fresh),{targets:mode==='both'});
}
const mode=process.argv[2];
assert(['sources','both','r3'].includes(mode));
const stats={};
const freeze=local('freeze.json');
const {trades,stats:tickStats}=play(freeze.dates,{bot:build(0,mode),
  configure:s=>{s.frozen=structuredClone(s.model);},lag:freeze.lag});
const daily=new Map();
for(const t of trades){
  const day=stamp(t.entryTime).slice(0,10);
  daily.set(day,(daily.get(day)??0)+1);
  assert(canEnter(t.entryTime)&&canEnter(t.confirmed)&&daily.get(day)<=rules.daily);
  assert(t.risk<=rules.maxRisk+1e-8&&t.rr>=rules.minR-1e-9);
  assert(t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60&&t.confirmed>=t.anchorTime+420);
  assert(t.zone.formed<=t.anchorTime&&t.targetTime+300<=t.confirmed);
}
stats.ticks=summary(trades);
console.log(stats);save('ticks-'+mode+'.json',{stats,tickStats,ledger:trades.map(t=>({
  side:t.side,entryTime:t.entryTime,source:t.zone.time,anchor:t.anchorTime,confirmed:t.confirmed,
  entry:t.entry,sl:t.sl,tp:t.tp,result:t.result,r:t.r,reason:t.reason}))});

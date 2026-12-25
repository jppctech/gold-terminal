// The same scanner, entry engine, archived quotes and safety rules.
// Only the score of an already available M5 retest changes.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {clock,days,stamp,play,summary} from '../../xau-coach/tape.mjs';
import {bars,cases,file,read as local,group,eligible} from '../journal.mjs';
import {compileIndependent} from '../../../lib/xau-independent.mjs';
import {matchZone} from '../../../lib/xau-policy.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {read,save,fitted} from './io.mjs';
import {compile} from './rank.mjs';
import {compete} from './contest.mjs';
import {customScanner} from './scanner.mjs';
const base=local('weights.json'),geometry=compile(fitted('gpu.json')),extra=read('contest.json');
assert.equal(extra.digest,read('events.json').digest);
function build(fold,contest){
  const original=compileIndependent(base,fold);
  return customScanner(contest?compete(original,extra):original,geometry);
}
let cache={};
function fillAfter(t) {
  const date=new Date((clock.toStored(t)+7200)*1000).toISOString().slice(0,10);
  if(!days.includes(date)) return null;
  if(cache.date!==date) {
    const raw=readFileSync(file('../xau-retest/cache/quotes/'+date+'.npy'));
    const start=clock.toUtc(Date.parse(date+'T00:00:00+02:00')/1000);
    cache={raw,start,date};
  }
  const {raw,start}=cache, offset=10+raw.readUInt16LE(8);
  let lo=0,hi=(raw.length-offset)/13;
  while(lo<hi) {
    const m=(lo+hi)>>1;
    if(start+raw.readInt32LE(offset+13*m)/1000<t) lo=m+1;
    else hi=m;
  }
  let proof;
  for(let i=offset+13*lo;i<raw.length;i+=13) {
    const time=start+raw.readInt32LE(i)/1000;
    if(time>=t+30) break;
    if(!proof && raw[i+12]) proof=time;
    if(proof && time>proof) return {time,bid:raw.readInt32LE(i+4)/100,ask:raw.readInt32LE(i+8)/100};
  }
  return null;
}

function replay(e,contest){
  const bot=build(group(e),contest),state=bot.createBotState();
  const a=e.testBar.time,t=e.source.time;
  for(const b of bars('1m',Math.min(a-36*3600,t-7200),a-60))bot.processMinute(state,b);
  const source=z=>z?.side===e.side&&z.time===t;
  const correct=matchZone(state.book.pivots.find(source),{...e,time:t},e.testBar).pass;
  let chosen=false,accepted=false,sameClock=false;
  const inspect=({test})=>{chosen=source(test?.zone);accepted=chosen&&test.strong;};
  for(const b of bars('1m',a,a+300+60*Math.max(20,e.minute||0))){
    bot.processMinute(state,b,{live:true,inspect:b.time===a+240?inspect:null});
    if(!state.order)continue;
    const o=state.order,q=fillAfter(o.confirmed);
    sameClock=source(o.zone)&&o.confirmed===e.taught.clock&&o.anchorTime===a;
    if(q)bot.processQuote(state,q);
    if(!state.pending?.retry||state.position)break;
  }
  return {chosen,accepted,correct,matchedEntry:correct&&sameClock&&!!state.position,opened:!!state.position};
}
const reviewed=read('journal.json').rows;
const rows=cases.flatMap((e,i)=>{
  const prev=reviewed[i];
  if(!eligible(e)&&prev.label!==0)return [];
  const check=replay(e,false),after=replay(e,true);
  for(const k of ['chosen','matchedEntry'])assert.equal(check[k],prev.after[k],e.id);
  return [{id:e.id,eligible:!!eligible(e),negative:prev.label===0,check,after}];
});
const count=(subset,key)=>Object.fromEntries(Object.keys(subset[0].check).map(k=>[k,subset.filter(t=>t[key][k]).length]));
const stats={};
for(const tag of ['eligible','negative']){
  const part=rows.filter(t=>t[tag]);
  stats[tag]={n:part.length,before:count(part,'check'),after:count(part,'after')};
}
const freeze=local('freeze.json');
const {trades,stats:tickStats}=play(freeze.dates,{bot:build(0,true),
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
console.log(stats);save('contest-check.json',{stats,rows,tickStats,ledger:trades.map(t=>({
  side:t.side,entryTime:t.entryTime,source:t.zone.time,anchor:t.anchorTime,confirmed:t.confirmed,
  entry:t.entry,sl:t.sl,tp:t.tp,result:t.result,r:t.r,reason:t.reason}))});

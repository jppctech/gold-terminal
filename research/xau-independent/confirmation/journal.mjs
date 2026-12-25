// Replay on the same individually held-out base folds as round 4.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {clock,days,stamp,play,summary} from '../../xau-coach/tape.mjs';
import {bars,cases,file,read as local,group,eligible} from '../journal.mjs';
import {matchZone} from '../../../lib/xau-policy.mjs';
import {rules,canEnter} from '../../../lib/xau-zone-bot.mjs';
import {get,save} from './io.mjs';
import {get as r4} from '../selection/io.mjs';
import {compile} from './model.mjs';
import {revised as study} from './revised.mjs';
import {original} from './base.mjs';
import {signature,modes as priorModes} from './lock.mjs';
const modes=[...priorModes,'revised'];
const fit=compile(get('gpu.json')),lock=signature();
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

function replay(e,mode){
  const events=[],bot=study(original(group(e)),fit,mode,v=>events.push(v)),state=bot.createBotState();
  const a=e.testBar.time,t=e.source.time;
  for(const b of bars('1m',Math.min(a-36*3600,t-7200),a-60))bot.processMinute(state,b);
  const source=z=>z?.side===e.side&&z.time===t;

  let chosen=false,accepted=false,correct=false,sameClock=false,selected=null,goal=null,entry=null;
  const inspect=({test,target})=>{
    chosen=source(test?.zone);
    accepted=chosen&&test.strong;
    correct=chosen&&matchZone(test.zone,{...e,time:t},e.testBar).pass;
    const z=test?.zone;
    selected=z&&{side:z.side,time:z.time,low:z.low,high:z.high,variant:z.variant};
    goal=target;
  };
  for(const b of bars('1m',a,a+300+60*Math.max(20,e.minute||0))){
    bot.processMinute(state,b,{live:true,inspect:b.time===a+240?inspect:null});
    if(!state.order)continue;
    const o=state.order,q=fillAfter(o.confirmed);
    sameClock=source(o.zone)&&o.confirmed===e.taught.clock&&o.anchorTime===a;
    if(q)bot.processQuote(state,q);
    entry={signal:o.confirmed,quote:q,objective:o.target.price,decision:q?state.lastDecision:'No quote'};
    if(!state.pending?.retry&&!state.pending?.deferred||state.position)break;
  }
  const matchedEntry=correct&&sameClock&&!!state.position;
  const matchedTarget=chosen&&goal!=null&&e.objective!=null&&Math.abs(goal.price-e.objective)<=.5;
  const test=events.find(t=>t.type==='M5'&&t.anchor===a&&t.source===e.source.time);
  const why=!chosen?'Other source':!correct?'Boundary or contact':!accepted?'Prior rejection score':
    !goal?'No target':test?.denied?'M5 veto':entry?.decision??'No matching M1 break';
  return {chosen,accepted,correct,matchedEntry,opened:!!state.position,matchedTarget,goal:goal?.price,
    selected,entry,why,events};
}
const previous=r4('journal.json');
const rows=previous.rows.map(row=>{
  const c=cases.find(t=>t.id===row.id);
  const checks=Object.fromEntries(modes.map(m=>[m,replay(c,m)]));
  for(const k of ['chosen','correct','matchedEntry','opened','matchedTarget'])assert.equal(row.both[k],checks.measure[k],row.id+' '+k);
  return {id:row.id,eligible:row.eligible,negative:row.negative,expected:row.expected,...checks};
});
const stats=modes.map(name=>{
  const count=key=>rows.filter(t=>t.eligible&&t[name][key]).length;
  return {name,opens:count('opened'),match:count('matchedEntry'),tp:count('matchedTarget'),bad:rows.filter(t=>t.negative&&t[name].opened).length};
});
console.table(stats);
save('journal.json',{signature:lock,rows,stats});
const freeze=local('freeze.json');
for(const mode of ['measure','combined','revised']){
  if(mode!=='revised'&&get('ticks-'+mode+'.json').signature===lock)continue;
  const {trades,stats}=play(freeze.dates,{bot:study(original(),fit,mode),configure:s=>{s.frozen=structuredClone(s.model);},lag:freeze.lag});
  const daily=new Map();
  for(const t of trades){
    const day=stamp(t.entryTime).slice(0,10);
    daily.set(day,(daily.get(day)??0)+1);
    assert(canEnter(t.entryTime)&&canEnter(t.confirmed)&&daily.get(day)<=rules.daily);
    assert(t.risk<=rules.maxRisk+1e-8&&t.rr>=rules.minR-1e-9);
    assert(t.entryTime>=t.confirmed&&t.entryTime<t.confirmed+60&&t.confirmed>=t.anchorTime+420);
  }
  const metrics=summary(trades);
  if(mode==='measure')assert.deepEqual(metrics,r4('ticks-both.json').stats.ticks);
  save('ticks-'+mode+'.json',{signature:lock,stats,metrics,trades:trades.map(t=>({entryTime:t.entryTime,side:t.side,r:t.r,score:t.score}))});
  console.log(mode,metrics);
}

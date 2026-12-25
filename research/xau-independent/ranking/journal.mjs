import { readFileSync } from 'node:fs';
import { clock,days,stamp } from '../../xau-coach/tape.mjs';
import { bars,cases,file,read,write,eligible,group,bandCase,masks } from '../journal.mjs';
import { compileIndependent,makeScanner,destination } from '../../../lib/xau-independent.mjs';
import { matchZone } from '../../../lib/xau-policy.mjs';
import { canEnter } from '../../../lib/xau-zone-bot.mjs';
import assert from 'node:assert/strict';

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
function trim(z) {
  if(!z) return null;
  const {side,time,low,high,variant}=z;
  return {side,origin:stamp(time),low,high,variant};
}
import {fitted as load,save,prior as previous} from './io.mjs';
import {compile} from './rank.mjs';
import {customScanner} from './scanner.mjs';
const weights=read('weights.json'),reviewed=compile(load('gpu.json'));
assert.equal(weights.digest,read('manifest.json').digest);
assert.equal(weights.folds.length,masks.length);
function run(e,fold,baseline=false,broad=false) {
  const model=compileIndependent(weights,fold);
  const bot=baseline?makeScanner(model):customScanner(model,reviewed,{broad});
  const s=bot.createBotState(),a=e.testBar.time, t=e.source.time;
  for(const b of bars('1m',Math.min(a-36*3600,t-7200),a-60)) bot.processMinute(s,b);
  const matches=z=>z?.side===e.side && z.time===t;
  const z=s.book.pivots.find(matches);
  const check=matchZone(z,{...e,time:t},e.testBar),before=trim(z);
  let visit,choice,objective,ifSource,order;
  const attempts=[];
  const inspect=({five,pool,test,target})=>{
    if(five.time!==a) return;
    visit=pool.find(o=>matches(o.zone));
    choice=test;
    objective=target?.price;
    ifSource=z&&destination(s.fives,z,model)?.price;
  };
  for(const b of bars('1m',a,a+300+60*Math.max(20,e.minute||0))){
    bot.processMinute(s,b,{live:true,inspect:b.time===a+240?inspect:null});
    if(!s.order) continue;
    order=s.order;
    const q=fillAfter(order.confirmed);
    if(q) bot.processQuote(s,q);
    attempts.push({zone:trim(order.zone),clock:stamp(order.confirmed),quote:q,target:order.target.price,
      decision:q?s.lastDecision:'Unverified quote'});
    if(!s.pending?.retry || s.position) break;
  }
  const chosen=matches(choice?.zone);
  const sameClock=!!order && order.confirmed===e.taught.clock && matches(order.zone) && order.anchorTime===a;
  const p=s.position,matchedEntry=sameClock&&!!p&&check.pass;
  const decision=!z?'Source missing':!check.pass?'Band or event differs':!canEnter(a+300)?'Outside entry hours':
    !visit?'No active retest':!chosen?'Other source selected':!visit.strong?'Confidence veto':
    !objective?'No target':!sameClock?'Signal or clock differs':attempts.at(-1).decision;
  return {...check,fold,before,visited:!!visit,chosen,selection:trim(choice?.zone),target:objective??null,
    givenSourceTP:ifSource??null,intent:visit?.quality??null,cut:model.cut,
    passes:!!visit&&(visit.strong),sameClock,matchedEntry,decision,attempts,
    position:p?{entry:p.entry,sl:p.sl,tp:p.tp,anchor:stamp(p.anchorTime),time:p.entryTime,score:p.score}:null};
}
const before=read('review.json'),v2=previous('journal.json');
const rows=cases.map((e,i)=>{
  const old=before.rows[i],fold=group(e);
  assert.equal(e.id,old.id);
  assert(!masks[fold][fold]);
  const base=run(e,fold,true),v=run(e,fold);
  assert.deepEqual(JSON.parse(JSON.stringify(base)),old.held,e.id);
  assert.equal(e.id,v2.rows[i].id);
  return {...old,after:v,broad:run(e,fold,false,true),custom:v2.rows[i].after,specialist:v2.rows[i].specialist};
});
function metrics(subset,k){
  const n=fn=>subset.filter(r=>fn(r[k],r)).length;
  return {n:subset.length,correctEventAndBand:n(v=>v.pass),selectedBand:n(v=>v.pass&&v.chosen),
    matchedEntry:n(v=>v.matchedEntry),selected:n(v=>v.chosen),accepted:n(v=>v.chosen&&v.passes),
    clock:n(v=>v.sameClock),target:n((v,r)=>v.chosen&&v.target!=null&&r.expected.tp!=null&&Math.abs(v.target-r.expected.tp)<=.5)};
}
const stats={};
for(const [k,subset] of Object.entries({drawings:rows.filter(r=>r.annotated),eligible:rows.filter(r=>r.eligible),
  negatives:rows.filter(r=>r.label===0),primary:rows.filter(r=>r.primary)})){
  stats[k]={before:metrics(subset,'held'),custom:metrics(subset,'custom'),ranking:metrics(subset,'after'),broad:metrics(subset,'broad'),specialist:metrics(subset,'specialist')};
  console.log(k); console.table(stats[k]);
}
save('journal.json',{stats,rows});

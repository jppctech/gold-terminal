import { readFileSync } from 'node:fs';
import { clock,days,stamp } from '../xau-coach/tape.mjs';
import { bars,cases,file,read,write,eligible,group,bandCase,masks } from './journal.mjs';
import { compileIndependent,makeScanner,destination } from '../../lib/xau-independent.mjs';
import { matchZone } from '../../lib/xau-policy.mjs';
import { canEnter } from '../../lib/xau-zone-bot.mjs';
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
const dev=process.argv.includes('--dev');
const weights=read(dev?'private/cpu.json':'weights.json');
assert.equal(weights.digest,read('manifest.json').digest);
assert.equal(weights.folds.length,masks.length);
function run(e,fold,ungated=false) {
  const model=compileIndependent(weights,fold);
  const bot=makeScanner(model,{ungated});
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
    !visit?'No active retest':!chosen?'Other source selected':!ungated&&!visit.strong?'Confidence veto':
    !objective?'No target':!sameClock?'Signal or clock differs':attempts.at(-1).decision;
  return {...check,fold,before,visited:!!visit,chosen,selection:trim(choice?.zone),target:objective??null,
    givenSourceTP:ifSource??null,intent:visit?.quality??null,cut:model.cut,
    passes:!!visit&&(ungated||visit.strong),sameClock,matchedEntry,decision,attempts,
    position:p?{entry:p.entry,sl:p.sl,tp:p.tp,anchor:stamp(p.anchorTime),time:p.entryTime,score:p.score}:null};
}
const rows=cases.map(e=>{
  const fold=group(e);
  assert(!masks[fold][fold]);
  return {id:e.id,primary:!!e.primary,annotated:bandCase(e),kind:e.kind,eligible:!!eligible(e),label:e.zoneLabel,
    expected:{...trim({...e,time:e.source.time}),anchor:e.anchor,clock:e.confirmed,entry:e.taught.price,
      event:e.event,sl:e.sl,tp:e.id==='audit-2'?4171.90:e.objective,unit:e.source.high-e.source.low},
    oldBand:e.blind?.pass,oldEntry:e.blind?.matchedEntry,
    held:run(e,fold),unfiltered:run(e,fold,true),fit:run(e,0)};
});
const stats={};
for(const key of ['held','unfiltered','fit']){
  const summarize=group=>{
    const r=group.map(v=>v[key]);
    const count=fn=>r.filter(fn).length;
    return {total:r.length,present:count(v=>v.sameSource),band:count(v=>v.pass),visit:count(v=>v.visited),
      selected:count(v=>v.chosen),selectedBand:count(v=>v.chosen&&v.pass),accepted:count(v=>v.chosen&&v.passes),
      clock:count(v=>v.sameClock),filledAtClock:count(v=>v.sameClock&&v.position),entry:count(v=>v.matchedEntry)};
  };
  const annot=rows.filter(r=>r.annotated);
  const targets=rows.filter(r=>r.primary && r.label===1 && r.expected.tp!=null);
  const near=(r,v)=>v!=null&&Math.abs(v-r.expected.tp)<=.5;
  stats[key]={annot:summarize(annot),drawn:summarize(annot.filter(r=>r.kind==='drawing')),
    exercises:summarize(annot.filter(r=>r.kind==='chart test')),primary:summarize(rows.filter(r=>r.primary)),
    eligible:summarize(rows.filter(r=>r.eligible)),negative:summarize(rows.filter(r=>r.label===0)),
    targets:{total:targets.length,withinHalfGivenSource:targets.filter(r=>near(r,r[key].givenSourceTP)).length,
      withinHalfChosen:targets.filter(r=>r[key].chosen&&near(r,r[key].target)).length}};
}
write(dev?'private/dev.json':'review.json',{stats,rows});
console.log(stats.held);
console.log('Previous no-template',rows.filter(r=>r.annotated&&r.oldBand).length,rows.filter(r=>r.eligible&&r.oldEntry).length);
console.log('Eligible decisions',rows.filter(r=>r.eligible).map(r=>r.id+' '+r.held.decision).join(' | '));

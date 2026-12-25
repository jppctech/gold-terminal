// Local teaching replay. Only this report builder reads the annotations.
// The live scanner sees M1 candles and bid/ask quotes, never the expected trade.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,writeFileSync,existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { clock, stamp, epoch, days, play, summary } from '../xau-coach/tape.mjs';
import { createBotState, processMinute, processQuote, confirmsEntry, canEnter } from '../../lib/xau-zone-bot.mjs';
import { bindPolicy, compilePolicy, matchZone, geometry, boundaryLibrary } from '../../lib/xau-policy.mjs';
import { referencePlan, journalCheck } from '../../lib/xau-checks.mjs';
import { buildPolicy } from '../../lib/xau-repair.mjs';
const file=f=>new URL(f,import.meta.url);
const load=f=>JSON.parse(readFileSync(file(f)));
const save=(f,v)=>writeFileSync(file(f),JSON.stringify(v,null,2)+'\n');
const cases=load('replay-cases.json');
const db=new DatabaseSync('data-mt5-utc120-local/market.sqlite',{readOnly:true});
const query=db.prepare('SELECT time,open,high,low,close,tick_volume FROM mt5_bars WHERE frame=? AND time BETWEEN ? AND ? ORDER BY time');
const bars=(frame,start,end)=>query.all(frame,clock.toStored(start),clock.toStored(end)).map(b=>({...b,time:clock.toUtc(b.time)}));
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=load('manifest.json').digest;
const models={baseline:null};
const annotated=cases.filter(r=>r.primary && ['drawing','chart test'].includes(r.kind));
const examples=annotated.flatMap(e=>{
  const t=epoch(e.origin), side=e.side, s=side==='long'?1:-1;
  const g=geometry(side,bars('5m',t-600,t+600),t);
  if(!g || t+900>epoch(e.anchor)) return [];
  const f=v=>(v-g.pivot)*s/g.unit;
  return [{side,x:g.x,start:f(s===1?e.low:e.high),end:f(s===1?e.high:e.low),group:e.origin.slice(0,10)}];
});
const templates=examples.map(({group,...row})=>row);
const geometryReview=annotated.map(e=>{
  const t=epoch(e.origin);
  const expected={side:e.side,time:t,low:e.low,high:e.high};
  function assess(refs) {
    const predicted=boundaryLibrary(refs)({side:e.side,time:t,formed:t+900},bars('5m',t-600,t+600));
    return matchZone(predicted,expected,e.testBar);
  }
  return {id:e.id,reproduction:assess(templates),excludedDay:assess(examples.filter(r=>r.group!==e.origin.slice(0,10)))};
});
save('geometry-check.json',geometryReview);
console.log('Template fit and excluded-day transfer, given the source',geometryReview.filter(x=>x.reproduction.pass).length,
  geometryReview.filter(x=>x.excludedDay.pass).length,geometryReview.length);
let artifact, frozen;
if(process.argv[2]==='--frozen') {
  frozen=load('locked.json');
  const {id,...locked}=frozen;
  if(hash(JSON.stringify(locked))!==id || JSON.stringify(templates)!==JSON.stringify(locked.bundle.templates))
    throw Error('Replay configuration changed');
  for(const [name,d] of Object.entries(locked.hashes)) if(hash(readFileSync(file(name)))!==d) throw Error('Changed '+name);
  const {bundle,rankCut}=locked;
  artifact=bundle.artifact;
  models.g4=compilePolicy(artifact,templates);
  models.strict=buildPolicy(bundle);
  models.specialist=buildPolicy({...bundle,rankCut});
  models.blind=buildPolicy({...bundle,templates:[],rankCut});
  models.ungated=buildPolicy(bundle,true);
} else if(process.argv[2]) {
  const bytes=readFileSync(process.argv[2]);
  artifact=JSON.parse(bytes);
  if(artifact.digest!==digest || hash(readFileSync(file('observations.json.gz')))!==digest) throw Error('Data fingerprint mismatch');
  models.g4=compilePolicy(artifact,templates);
  save('seed-bundle.json',{artifact,templates});
}
const modelId=frozen?.id??(artifact?hash(JSON.stringify({artifact,templates})):'baseline');
let cache={};
function fillAfter(t) {
  if(!t) return;
  const date=new Date((clock.toStored(t)+7200)*1000).toISOString().slice(0,10);
  if(!days.includes(date)) return;
  if(cache.date!==date) {
    const raw=readFileSync(file('../xau-retest/cache/quotes/'+date+'.npy'));
    const start=clock.toUtc(Date.parse(date+'T00:00:00+02:00')/1000);
    cache={raw,start,date};
  }
  const {raw,start}=cache;
  const offset=10+raw.readUInt16LE(8);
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
}
function trimmed(z) {
  if(!z) return null;
  const {low,high,time,formed,side,variant,armed}=z;
  return {low,high,time,formed,side,variant,armed};
}
function evaluate(e,policy) {
  const a=epoch(e.anchor), source=epoch(e.origin);
  const state=bindPolicy(createBotState(),policy);
  state.frozen=structuredClone(state.model);
  const warmup=bars('1m',Math.min(a-36*3600,source-7200),a-60);
  // Freeze the pre-return view before releasing the reaction bar.
  for(const b of warmup) processMinute(state,b);
  const z=state.zones.find(o=>o.side===e.side && o.time===source);
  const shape=trimmed(z);
  const expected={time:source,side:e.side,low:e.low,high:e.high};
  const check=matchZone(z,expected,e.testBar);
  const frames=bars('1m',a,a+300+60*Math.max(20,e.minute||0));
  let tested,order,q,opened,first,attempts=[];
  for(const b of frames) {
    processMinute(state,b,{live:true,onReactions(events){
      if(b.time===a+240) tested=events.find(t=>t.zone.time===source && t.zone.side===e.side);
    }});
    if(b.time===a+240) first=state.lastDecision;
    if(state.order) {
      order=state.order;
      q=fillAfter(order.confirmed);
      if(q) processQuote(state,q);
      opened=state.position;
      attempts.push({confirmed:order.confirmed,quote:q,decision:q?state.lastDecision:'No distinct quote'});
      if(state.pending?.retry && !opened) continue;
      break;
    }
  }
  const confirmed=order?.confirmed;
  const sameClock=!!confirmed && !!e.confirmed && stamp(confirmed)===e.confirmed && order.anchorTime===a &&
      order.side===e.side && order.zone.time===source;
  const decision= !check.sameSource?'Source missing at return':
    e.kind!=='line' && !check.pass?'Zone or visit differs':
    !canEnter(a+300)?'Outside paper hours':
    !tested?'No eligible visit':!(tested.accept??tested.strong)?'Reaction filtered':
    !tested.target?'No target':!sameClock?'Signal or source differs':
    !q?'Quote unverified':opened?'Simulated entry':state.lastDecision;
  return {...check,shape,decision,confirmed,attempts,first,matchedSignal:sameClock,accepted:tested?.accept??tested?.strong,
    execution:order?(q?state.lastDecision:'No distinct archived quote'):null,
    opportunity:order?{zone:trimmed(order.zone),side:order.side,anchor:order.anchorTime,quote:q,minute:order.minute}:null,
    position:opened?{side:opened.side,entry:opened.entry,sl:opened.sl,tp:opened.tp,entryTime:opened.entryTime,score:opened.score}:null,
    target:tested?.target,quality:tested?.quality,rejection:tested?.rejection,
    matchedEntry:sameClock && !!opened && check.pass};
}
function taught(e) {
  const a=epoch(e.anchor);
  const reference=a+(e.id==='2'?0:300);
  const m=bars('1m',reference,reference+60*Math.max(20,e.minute??0));
  const idx=m.findIndex((b,i)=>{
    if(e.id==='1') return b.close<b.open;
    if(e.id==='2') return b.high>=e.low && b.low<=e.high;
    if(e.id==='3') return b.close<b.open && b.close<e.line;
    return i>0 && confirmsEntry(e.side,m[i-1],b);
  });
  const continuous=idx>=0 && m.slice(0,idx+1).every((b,i)=>b.time===reference+60*i);
  const observed=continuous?m[idx].time+(e.id==='2'?0:60):null;
  const confirmed=e.event==='miss'?null:observed;
  if(e.confirmed && stamp(observed)!==e.confirmed) throw Error('Clock mismatch '+e.id);
  const quote=confirmed && !e.trigger?fillAfter(confirmed):null;
  const price=quote?(e.side==='long'?quote.ask:quote.bid):null;
  return {clock:confirmed,observed,quote,price,inHours:confirmed?canEnter(confirmed):false,
    trigger:e.trigger||'First directional close past the preceding minute',
    outcome:e.outcome??e.quoteEvidence?.[2]??null};
}
function plot(e) {
  const t=epoch(e.origin),a=epoch(e.anchor);
  // Keep the actual time on each bar. Disjoint excerpts are marked on the plot.
  const five=bars('5m',t-1800,a+3600).filter(b=>b.time<=t+3000 || b.time>=a-5100);
  const one=bars('1m',a+300,a+300+60*Math.max(9,e.minute??0));
  const compact=b=>[b.time,b.open,b.high,b.low,b.close];
  return {five:five.map(compact),one:one.map(compact)};
}
const reviews=cases.map(e=>{
  const row={...e,taught:taught(e),plot:plot(e),
    ...Object.fromEntries(Object.entries(models).map(([k,m])=>[k,evaluate(e,m)]))};
  row.reference=referencePlan(row);
  return row;
});
const stats={};
for(const name of Object.keys(models)) {
  const primary=reviews.filter(e=>e.primary);
  const marked=primary.filter(e=>e.kind==='drawing');
  const tests=primary.filter(e=>e.kind==='chart test');
  const score=rows=>({count:rows.length,source:rows.filter(e=>e[name].sameSource).length,
    overlap90:rows.filter(e=>e[name].pass).length,entries:rows.filter(e=>e[name].matchedEntry).length});
  stats[name]={drawn:score(marked),tests:score(tests),all:score(primary.filter(e=>e.kind!=='line')),
    wrongSignals:primary.filter(e=>e[name].position && !e[name].matchedEntry).length,
    clock:primary.filter(e=>e[name].matchedSignal).length,check:journalCheck(reviews,name)};
}
const checked=stats.specialist??stats.g4;
const journalOK=checked?.check.passed??false;
const report={digest,modelId,stats,journalOK,reviews,geometryReview};
save(frozen?'refit-replay.json':artifact?'candidate-replay.json':'baseline-replay.json',report);
console.log(JSON.stringify(stats), 'Journal gate',journalOK);
db.close();
if(!frozen && !process.argv.includes('--windows') && artifact) {
  const runs=[],ledger=[];
  const dates=days.filter(d=>d>='2026-08-01' && d<'2026-10-01');
  for(const [name,policy] of Object.entries(models)) {
    const configure=s=>{s.frozen=structuredClone(s.model);bindPolicy(s,policy);};
    for(const lag of [100,2000,4000]) {
      const {trades,stats:info}=play(dates,{lag,configure});
      const result={name,lag,dates:dates.length,ticks:info.ticks,...summary(trades)};
      runs.push(result);
      console.log(result);
      for(const t of trades) ledger.push({name,lag,id:t.id,entryTime:t.entryTime,exitTime:t.exitTime,side:t.side,
        zone:trimmed(t.zone),entry:t.entry,sl:t.sl,tp:t.tp,exit:t.exit,pnl:t.pnl,r:t.r,result:t.result,reason:t.reason});
    }
  }
  save('comparisons.json',{digest,modelId,runs,ledger});
}
// Historical replay is an isolated study. It cannot authorize activation.
if(!artifact) save('../../lib/xau-replays.json',report);

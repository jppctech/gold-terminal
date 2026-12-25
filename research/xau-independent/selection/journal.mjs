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
  const bot=build(group(e),mode),state=bot.createBotState();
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
    if(!state.pending?.retry||state.position)break;
  }
  const matchedEntry=correct&&sameClock&&!!state.position;
  const matchedTarget=chosen&&goal!=null&&e.objective!=null&&Math.abs(goal.price-e.objective)<=.5;
  const why=!chosen?'Other source':!correct?'Boundary or contact':!accepted?'Confidence':!goal?'No target':
    !sameClock?'Timing':entry?.decision;
  return {chosen,accepted,correct,matchedEntry,opened:!!state.position,matchedTarget,goal,selected,entry,why};
}
const reviewed=read('journal.json').rows;
const methods=['r3','sources','both'];
const rows=cases.flatMap((e,i)=>{
  const prev=reviewed[i];
  if(!eligible(e)&&prev.label!==0)return [];
  const checks=Object.fromEntries(methods.map(m=>[m,replay(e,m)]));
  for(const k of ['chosen','matchedEntry'])assert.equal(checks.r3[k],prev.after[k],e.id);
  return [{id:e.id,eligible:!!eligible(e),negative:prev.label===0,expected:e.objective,...checks}];
});
const count=(subset,key)=>Object.fromEntries(['chosen','accepted','correct','matchedEntry','opened','matchedTarget'].map(k=>[k,subset.filter(t=>t[key][k]).length]));
const stats={};
for(const tag of ['eligible','negative']){
  const part=rows.filter(t=>t[tag]);
  stats[tag]={n:part.length,...Object.fromEntries(methods.map(k=>[k,count(part,k)]))};
  console.table(stats[tag]);
}
save('journal.json',{stats,rows});

// Same event clock, eligibility set and execution convention as the locked R6 comparison.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {clock,days} from '../../xau-coach/tape.mjs';
import {bars,cases,file,group} from '../journal.mjs';
import {matchZone} from '../../../lib/xau-policy.mjs';
import {bot as create} from './engine.mjs';
import {get as r6} from '../competition/io.mjs';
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

function replay(e,pick){
  const bot=create(pick,group(e));
  const state=bot.createBotState();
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

  return {chosen,correct,matchedEntry,opened:!!state.position,matchedTarget,goal:goal?.price,selected,entry,accepted};
}
export function journal(pick,baseline){
  const rows=r6('journal.json').rows.map(({id,eligible,negative,R6})=>{
    const r=replay(cases.find(c=>c.id===id),pick);
    if(baseline)for(const k of ['chosen','correct','matchedEntry','opened','matchedTarget'])assert.equal(r[k],R6[k],id+' '+k);
    return {id,eligible,negative,...r};
  });
  const pos=rows.filter(r=>r.eligible),neg=rows.filter(r=>r.negative);
  return {eligible:pos.length,controls:neg.length,bad:neg.filter(r=>r.opened).length,
    ...Object.fromEntries(['chosen','correct','matchedEntry','opened','matchedTarget'].map(k=>[k,pos.filter(r=>r[k]).length])),rows};
}

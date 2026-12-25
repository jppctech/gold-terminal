import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { base, candle, fixture } from './xau-bot-fixture.mjs';
import { createBotState, processMinute, processQuote, interruptBot, tightenTarget } from '../lib/xau-zone-bot.mjs';
import { advanceStructure } from '../lib/xau-zones.mjs';
import { attachCoach,compileCoach } from '../lib/xau-coach-model.mjs';
import { zoneVector } from '../lib/xau-coach.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../lib/'+name,import.meta.url)));
const model=read('xau-coach-reviewed.json');
const library=read('xau-coach-cases.json');
function plan(short=false,coach) {
  const state=attachCoach(createBotState(),coach);
  for(const b of fixture(short)) processMinute(state,b,{live:true});
  return state;
}
const zone=(side,low,high)=>({side,low,high,id:side+'-'+low,time:base-1800,formed:base-900,
  tests:0,armed:true,range:3,departure:2,visiting:false,breakCount:0});
const quote=(s,bid)=>({time:s.order.confirmed+.3,bid,ask:bid+.2});

test('a reclaimed shelf requires two closes and leaves the tradable wick intact on both sides', () => {
  for (const sign of [1,-1]) {
    const s=createBotState();
    const bars=[[13,14,11.5,12],[12,14,11.7,13.5],[13.5,14,10,10.5],[10.5,14,10.4,13],[13,15,12,14]];
    for (const [i,[o,h,l,c]] of bars.entries()) {
      const reflect=x=>sign===1?x:30-x;
      advanceStructure(s,candle(base+i*300,reflect(o),reflect(sign===1?h:l),reflect(sign===1?l:h),reflect(c)));
      if (i<4) assert.equal(s.zones.length,0);
    }
    const z=s.zones.find(row=>row.side===(sign===1?'long':'short'));
    assert.deepEqual([z.low,z.high],sign===1?[10,10.5]:[19.5,20]);
    assert.deepEqual([z.context.low,z.context.high],sign===1?[10,12]:[18,20]);
    assert.equal(z.context.formed,base+1500);
  }
});

test('a paired pivot adds advisory context at confirmation without changing the prior signal', () => {
  const s=createBotState();
  const bars=[[5,12,4,10],[10,14,6,13.8],[13.8,15,8,9],[9,11,5,6],[6,10,5,7],
    [7,14.9,6.5,12.5],[12.5,14,7,8],[8,12.5,7,11]];
  let original;
  for (const [i,row] of bars.entries()) {
    advanceStructure(s,candle(base+i*300,...row));
    if (i===4) original={...s.zones.find(z=>z.side==='short')};
    if (i<7) assert.ok(!s.zones.some(z=>z.context));
  }
  const z=s.zones.find(z=>z.id===original.id);
  assert.equal(original.context,undefined);
  assert.deepEqual([z.low,z.high],[original.low,original.high]);
  assert.deepEqual([z.context.low,z.context.high,z.context.formed],[12.5,15,base+2400]);
});

test('Oct 13 weak rejection is observed once, without arming a paper trade',()=>{
  const s=createBotState();
  s.zones=[zone('short',4174.99,4175.86),zone('long',4151,4156.57)];
  for(let i=0;i<5;i++) processMinute(s,i?candle(base+i*60,4173.61,4173.61,4173.61,4173.61):
    candle(base,4167.66,4175.46,4167.53,4173.61),{live:true});
  assert.equal(s.pending,null);
  assert.match(s.lastDecision,/Weak/);
  assert.equal(s.zones[0].armed,false);
  assert.equal(s.model.samples,0);
});

test('Oct 13 confirmation includes demand confirmed on the rejection close',()=>{
  const s=createBotState();
  const bars=[[4173.51,4175.43,4171.41,4171.84],[4171.90,4174.01,4171.16,4172.43],
    [4172.33,4176.02,4170.57,4173.96],[4173.96,4180.80,4173.92,4179.72],
    [4179.69,4179.86,4175.75,4176.52]].map((row,i)=>candle(base+i*300,...row));
  s.fives=bars.slice(0,4);
  s.zones=[zone('short',4179.39,4180.09),zone('long',4166,4167.66)];
  const [event]=advanceStructure(s,bars[4]);
  assert.equal(event.target.price,4171.90);
  assert.equal(event.target.time,bars[2].time);
  assert.equal(s.zones.at(-1).formed,bars[4].time+300);
});

test('a newly confirmed obstacle tightens the plan and cannot move TP farther',()=>{
  for(const short of [false,true]) {
    const s=plan(short),p=s.order;
    const close=p.previous.close;
    const z=short?zone('long',183,185):zone('short',115,117);
    z.formed=p.confirmed+300;
    const initial=p.target;
    tightenTarget([z],p,close,p.confirmed);
    assert.equal(p.target,initial);
    z.formed=p.confirmed;
    tightenTarget([z],p,close,p.confirmed);
    assert.equal(p.target.price,short?185:115);
    tightenTarget([],p,close,p.confirmed);
    processQuote(s,quote(s,close));
    assert.equal(s.position,null);
    assert.match(s.lastDecision,/below 2R/);
  }
});

test('lost far edge and marginal post-break recoveries veto both directions once',()=>{
  for(const short of [false,true]) for(const outside of [false,true]) {
    const s=plan(short);
    s.order.outside=outside;
    const edge=short?s.order.zone.high:s.order.zone.low;
    const q=quote(s,edge+(short?-1:1)*(outside ? .01 : -.01));
    processQuote(s,q);
    assert.equal(s.order,null);
    assert.equal(s.position,null);
    assert.match(s.lastDecision,outside?/spread/:/far edge/);
    processQuote(s,{...q,time:q.time+1,bid:short?195:105,ask:short?195.2:105.2});
    assert.equal(s.position,null);
    assert.equal(s.dayCount,0);
  }
});

test('chart vectors ignore later bars, preserve mirrored candle evidence and avoid future labels',()=>{
  const s=plan(),p=s.order;
  const a=zoneVector(p.zone,p.reaction,s.fives);
  const late=candle(p.reaction.time+300,200,300,1,300);
  assert.deepEqual(zoneVector(p.zone,p.reaction,[...s.fives,late]),a);
  assert.deepEqual(a,p.chart);
  const mirror=plan(true).order.chart;
  for(let i=1;i<a.length;i++) assert.ok(Math.abs(a[i]-mirror[i])<1e-8);
});

test('local model rejects incompatible features or nonfinite weights',()=>{
  assert.throws(()=>compileCoach({...model,version:99}));
  const corrupt=structuredClone(model);
  corrupt.heads.zone.coached.w[0][0]=NaN;
  assert.throws(()=>compileCoach(corrupt));
  const invalid=structuredClone(model);
  invalid.heads.entry.keys.reverse();
  assert.throws(()=>compileCoach(invalid));
  assert.throws(()=>compileCoach(model,{library:{...library,digest:'wrong'}}));
  assert.throws(()=>compileCoach(model,{library:{...library,lessons:[{x:[0]}]}}));
});

test('advisory low score leaves entry intact and only verified exits update counters',()=>{
  const copy=structuredClone(model);
  copy.heads.entry.cutoff=.9999;
  const coach=compileCoach(copy,{library});
  const s=plan(false,coach);
  processQuote(s,quote(s,104.6));
  assert.ok(s.position.assessment.below);
  assert.ok(s.position.assessment.similar.note);
  const tr=processQuote(s,{time:s.position.entryTime+1,bid:123,ask:123.2});
  assert.equal(tr.result,'win');
  assert.equal(Object.values(s.shadow)[0].flaggedWins,1);
  const interrupted=plan(false,coach);
  processQuote(interrupted,quote(interrupted,104.6));
  interruptBot(interrupted,'test');
  assert.equal(interrupted.shadow,undefined);
  const replay=plan(false,compileCoach(copy,{mode:'candidate'}));
  processQuote(replay,quote(replay,104.6));
  assert.equal(replay.position,null);
  assert.match(replay.lastDecision,/cutoff/);
});

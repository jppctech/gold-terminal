import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildPolicy,compileEntry } from '../lib/xau-repair.mjs';
import { matchZone, bindPolicy, policyFor } from '../lib/xau-policy.mjs';
import { journalCheck, referencePlan } from '../lib/xau-checks.mjs';
import { objectives,rankObjective } from '../lib/xau-objective.mjs';
import { createBotState, processMinute, processQuote, rules, canEnter } from '../lib/xau-zone-bot.mjs';
import { readTrainingReplay } from '../server/xau-bot.mjs';
import { study,describeSource } from '../research/xau-g4/width.mjs';
import { base, candle, fixture } from './xau-bot-fixture.mjs';

const bytes=name=>readFileSync(new URL('../research/xau-g4/'+name,import.meta.url));
const load=name=>JSON.parse(bytes(name));
const hash=x=>createHash('sha256').update(x).digest('hex');
const {id,...locked}=load('locked.json');
const {bundle,rankCut}=locked;
const report=load('../../lib/xau-replays.json');

test('L4 exports match the download, training inputs and numerical probes',()=>{
  assert.equal(hash(bytes('../../lib/tickspire-g4-5815de52d0c0.json')),'23ec0934b7a1b1752b41d233412791ca403f7dac71f405f57441b6148aab34a2');
  assert.equal(hash(bytes('../../lib/tickspire-refit-fcbad94912ae.json')),'0618de7f3ac756c336dcffa064bb176efdf3cf23854340f81398d40451006462');
  assert.equal(hash(bytes('style-data.json')),bundle.styleDigest);
  assert.equal(hash(bytes('tickspire-entry-data.json')),bundle.calibration.digest);
  assert.equal(hash(JSON.stringify(locked)),id);
  const policy=buildPolicy({...bundle,rankCut});
  assert.ok(Object.isFrozen(policy));
  assert.equal(policyFor(createBotState()),undefined);
  const corrupt=structuredClone(bundle.calibration);
  corrupt.weights[0]=NaN;
  assert.throws(()=>compileEntry(corrupt),/calibration/);
  const bad=structuredClone(bundle.style);
  bad.probes[0][1]+=1;
  assert.throws(()=>buildPolicy({...bundle,style:bad}),/parity/);
  const input=bundle.calibration.probes[0][0];
  assert.ok(policy.entry(input.with(9,11))<policy.entry(input.with(9,8)));
});

test('overlap requires the same source, side and visit at the return, with no future pivot',()=>{
  const ref={low:100,high:110,time:0,side:'long'};
  const visit={low:100,high:113,time:1200};
  const check=patch=>matchZone({...ref,formed:900,...patch},ref,visit);
  assert.ok(check({high:109}).pass);
  assert.ok(!check({high:108.99}).pass);
  assert.ok(!check({low:101}).pass); // sweep vs touch
  assert.ok(!check({time:300}).pass);
  assert.ok(!check({formed:1500}).pass);
  assert.ok(!check({side:'short'}).pass);
});

test('the rehearsal is opt-in, keeps the clock, band, fill and wrong sources separate',async()=>{
  const replay=await readTrainingReplay();
  assert.equal(replay.modelId,id);
  assert.equal(replay.cases.length,78);
  assert.equal(replay.cases.filter(e=>e.primary).length,43);
  assert.equal(replay.cases.filter(e=>e.zoneLabel===0).length,7);
  assert.deepEqual(replay.counts.specialist,{bands:23,total:23,signals:11,entries:1,eligible:14});
  assert.equal(replay.counts.blind.bands,5);
  assert.equal(replay.counts.ungated.entries,10);
  assert.ok(!('bundle' in replay) && !('trades' in replay) && !('snapshot' in replay));
  const e=replay.cases.find(e=>e.id==='40');
  assert.equal(e.models.specialist.position.entry,e.taught.price);
  assert.notEqual(e.pivot,e.models.specialist.chosen.time);
  assert.ok(!e.models.specialist.matchedEntry);
  const audit=replay.cases.filter(e=>e.kind==='audit').map(e=>e.models.specialist.audit);
  assert.deepEqual(audit.map(a=>a.passed),[true,false,true,null,null,true,false]);
  assert.equal(referencePlan(replay.cases.find(e=>e.id==='36')).reason,'Outside paper hours');
  assert.deepEqual(journalCheck(report.reviews,'specialist'),report.stats.specialist.check);
  assert.equal(report.result.eligibleForForward,false);
  assert.equal(report.result.checks.reserved,false);
  assert.equal(report.journalOK,false);
});

test('future candles cannot affect width or objective, and date groups never train on each other',()=>{
  const e=report.reviews.find(e=>e.id==='39');
  const t=e.source.time, end=e.testBar.time+300;
  const desc=bars=>describeSource(e.side,t,bars);
  assert.deepEqual(desc(e.plot.five),desc(e.plot.five.filter(b=>b[0]<=t+600)));
  const bars=e.plot.five.map(b=>candle(...b));
  const filtered=objectives(bars.filter(b=>b.time<end),e.side,end);
  assert.deepEqual(objectives(bars,e.side,end),filtered);
  assert.ok(filtered.rows.length);
  const target=load('target-study.json');
  const choice=rankObjective(target.model,filtered.rows);
  assert.ok(choice.time+900<=end && choice.price>e.testBar.close);
  const width=study(report.reviews);
  assert.deepEqual(load('width-study.json').rows,width.rows);
  const dates=id=>{
    const r=report.reviews.find(r=>r.id===id);
    return [r.anchor.slice(0,10),r.origin.slice(0,10)];
  };
  for(const row of [...width.rows,...target.cases]) for(const prior of row.training??row.train) {
    assert.ok(!dates(prior).some(d=>dates(row.id).includes(d)));
  }
});

function waiting() {
  const state=createBotState();
  for(const b of fixture()) processMinute(state,b,{live:true});
  assert.ok(state.order);
  bindPolicy(state,{...buildPolicy(bundle),stop:()=>2,worthwhile:()=>true});
  state.zones=[];
  state.order.target.price=140;
  processQuote(state,{time:base+57*60+.5,bid:105.6,ask:105.8});
  assert.equal(state.position,null);
  assert.equal(state.pending.retry.stop,97);
  assert.equal(state.dayCount,0);
  return state;
}

test('over-budget quote waits for a distinct pullback, two fresh M1 bars and executable ask',()=>{
  const state=waiting();
  const push=(n,o,h,l,c)=>processMinute(state,candle(base+n*60,o,h,l,c),{live:true});
  push(57,105,106,101,103);
  assert.ok(state.pending.retry.waiting); // straddles original quote
  push(58,103,104,101,103.4);
  assert.equal(state.pending.retry.waiting,false);
  assert.equal(state.order,null);
  push(59,103.4,105,103,104.5);
  assert.equal(state.order.confirmed,base+60*60);
  processQuote(state,{time:base+60*60+.5,bid:104.5,ask:104.7});
  assert.equal(state.position.entry,104.7);
  assert.equal(state.position.sl,97);
  assert.ok(state.position.risk<=rules.maxRisk && state.position.rr>=rules.minR);
});

test('pullback is cancelled by the original stop, target or a session cutoff',()=>{
  for(const bid of [96.99,140.01,101]) {
    const s=waiting();
    processQuote(s,{bid,ask:bid+.2,time:bid===101?base+16*3600:base+57*60+2});
    assert.ok(!s.pending && !s.order && !s.position);
  }
});

test('frozen results retain unknowns, entry hours and distinct archive partitions',()=>{
  const times=load('entry-rows.json');
  assert.ok(times.fit.at(-1)[1]<times.validation[0][0]);
  const reviewed=load('reviewed-test.json'), reserved=load('reserved-test.json');
  assert.equal(reserved.id,id);
  assert.equal(reviewed.id,id);
  assert.ok(reserved.dates.every(d=>!reviewed.dates.includes(d)));
  for(const r of report.reviews) for(const day of [r.origin,r.anchor,r.confirmed].filter(Boolean))
    assert.ok(!reserved.dates.includes(day.slice(0,10)));
  for(const study of [reserved,reviewed]) for(const run of study.runs) {
    const rows=study.ledger.filter(r=>r.name===run.name&&r.lag===run.lag);
    assert.equal(rows.length,run.n+run.unknown);
    assert.equal(rows.filter(t=>t.pnl==null).length,run.unknown);
    for(const r of rows) {
      assert.ok(canEnter(r.confirmed)&&canEnter(r.entryTime));
      const risk=Math.abs(r.entry-r.sl);
      assert.ok(risk*rules.lot*rules.contract<=rules.maxRisk+1e-9);
      assert.ok(Math.abs(r.tp-r.entry)+1e-9>=rules.minR*risk);
    }
  }
});

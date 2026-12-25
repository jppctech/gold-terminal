import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {get,file} from './io.mjs';
import {advance,createBook,sessionBreak,form,asTest} from './structure.mjs';
import {get as r6} from '../competition/io.mjs';
import {compile} from './rank.mjs';
const last=Date.parse('2026-10-16T20:55Z')/1000;
const after=Date.parse('2026-10-18T22:00Z')/1000;
const a={open:12,high:13,low:11,close:12};
const seq=[...Array.from({length:12},()=>a),{...a,low:10},a,{...a,low:10.1},
  {...a,high:15,close:14},{...a,open:14,low:14,high:17,close:16}].map((o,i)=>({...o,time:last+(i-16)*300}));
const contact={open:15,high:16,low:10.3,close:14,time:after};
const mirror=b=>({open:100-b.open,high:100-b.low,low:100-b.high,close:100-b.close,time:b.time});
function run(series){
  const b=createBook();let hits;
  for(const o of series)hits=advance(b,o);
  return {b,hits};
}
test('Weekend base survives, reverses symmetrically and has no future inputs',()=>{
  assert.equal(sessionBreak(last,after),'weekend');
  assert.equal(sessionBreak(last,last+3600),'daily');
  assert.equal(sessionBreak(last,last+600),'reset');
  const {hits,b}=run([...seq,contact]);
  const z=hits.find(o=>o.origin.defended&&o.origin.side==='long');
  const q=run([...seq,contact].map(mirror)).hits.find(o=>o.origin.defended&&o.origin.side==='short');
  assert(z.origin.carried&&z.origin.formed===last+300);
  assert.equal(z.origin.time,seq[12].time);
  assert.deepEqual(z.x.map(x=>x||0),q.x.map(x=>x||0));
  assert.equal(z.bands[0].variant,'Defended base');
  assert.equal(z.bands[0].low,10);assert.equal(z.bands[0].high,13);
  assert.equal(q.bands[0].low,87);assert.equal(q.bands[0].high,90);
  assert.equal(b.parents[0].low,10);
  const earlier=JSON.stringify(asTest(z,z.bands[0]));
  advance(b,{...contact,low:1,time:after+300});
  assert.equal(JSON.stringify(asTest(z,z.bands[0])),earlier);
  assert.throws(()=>advance(b,contact),/chronological/);
});
test('Interrupted launches, unfinished bars and broken or stale bases cannot rearm',()=>{
  assert.equal(form(seq.slice(0,-1),12,'long',4),null);
  assert.equal(form(seq.filter((_,i)=>i!==13),12,'long',4),null);
  const disrupted=run([...seq,{...contact,time:last+600}]);
  assert.equal(disrupted.b.parents.length,0);assert.equal(disrupted.hits.length,0);
  const broken=run([...seq,{time:last+300,open:15,low:3,high:15,close:4},contact]);
  assert.equal(broken.b.parents.length,0);
  const {b}=run([...seq,contact]);
  for(let i=1;i<=434;i++)advance(b,{time:after+300*i,open:15,close:15,high:15,low:15});
  assert.equal(b.parents.length,0);
  assert(!b.active.some(v=>v.zone.time===seq[12].time));
});
test('Three closes retire narrow bands without mutating prior snapshots',()=>{
  const {b}=run(seq);
  const lookup=()=>b.active.find(x=>x.zone.defended&&x.zone.side==='long');
  assert(lookup().bands.some(v=>v.low<9.6));
  for(let i=1;i<=3;i++)advance(b,{open:10,close:9.6,high:11,low:9,time:last+i*300});
  assert(lookup().bands.length&&lookup().bands.every(v=>v.low<=9.6));
});
const privateData={skip:!existsSync(file('review.json'))};
test('M1 replay preserves the weekend base, and keeps displaced demand out of the M5 selection',privateData,async()=>{
  const {bot}=await import('./bot.mjs');
  const {bars}=await import('../journal.mjs');
  const {epoch}=await import('../../xau-coach/tape.mjs');
  const a=epoch('2026-12-21 08:50'),b=epoch('2026-12-21 14:10');
  const stream=bars('1m',a-4*86400,b+240);
  for(const mode of ['R7','R8']){
    const e=bot(mode),s=e.createBotState(),seen=[];
    for(const m of stream){
      const inspect=m.time===a+240||m.time===b+240?({test})=>seen.push(test?.zone):null;
      e.processMinute(s,m,{inspect});
    }
    assert.equal(seen.length,2);
    if(mode==='R7')assert(!seen[0]);
    else {
      assert.equal(seen[0].variant,'Defended base');
      assert.deepEqual([seen[0].low,seen[0].high],[3644.28,3647.31]);
      assert.equal(seen[0].time,epoch('2026-12-18 22:50'));
    }
    assert(!seen[1]);
  }
});
test('All fold masks exclude the held month and preserve each case weight',privateData,()=>{
  const {folds}=get('meta.json'),raw=JSON.parse(gunzipSync(readFileSync(file('training.gz'))));
  const screens=get('screens.json'),rows=r6('sets.json').rows;
  for(const name of ['source','band']){
    let i=0;
    for(const row of rows){
      const hit=screens[row.id].find(h=>h.origin.time===row.target.source&&h.origin.side===row.target.side);
      if(!hit)continue;
      const f=raw[name][i];
      if(!f)break;
      const candidates=name==='source'?screens[row.id].map(o=>o.x):hit.bands.map(o=>o.x);
      if(!candidates.some(x=>JSON.stringify(x)===JSON.stringify(f.x[0])))continue;
      assert(Math.abs(f.y.reduce((a,b)=>a+b,0)-1)<1e-9);
      for(const [j,fold] of folds.entries()){
        const allowed=fold==='all'||(fold==='forward'?row.month<'2026':
          fold.startsWith('dev')?row.month<'2026'&&row.month!==fold.slice(3):row.month!==fold);
        assert.equal(f.mask[j],+allowed);
      }
      i++;
    }
    assert.equal(i,raw[name].length);
  }
});
test('All 123 saved candidate sets use only the formation and return history, with GPU and CPU decision parity',privateData,()=>{
  const screens=get('screens.json'),gpu=compile(),cpu=compile(get('cpu.json')),policy=get('policy.json');
  const reviews=get('review.json');
  for(const key of ['later','byMonth'])for(const r of reviews[key].list){
    const h=screens[r.id],f=key==='later'?'forward':r.month;
    assert(h.every(v=>v.origin.formed<=r.a&&v.bar.time===r.a&&v.origin.formed>v.origin.time));
    for(const [k,config,prior] of [['combined',policy.combined,r.prior.z],['independent',policy.bare,null]]){
      assert.deepEqual(gpu(h,prior,f,config).z,r[k].z);
      assert.deepEqual(cpu(h,prior,f,config).z,r[k].z);
    }
  }
});
test('R8 market changes and journal controls reconcile with replay ledgers',privateData,async()=>{
  const {freeze}=await import('./freeze.mjs');
  const {summary}=await import('../../xau-coach/tape.mjs');
  const {signature}=freeze(),audit=get('review.json');
  assert.equal(audit.journal.R8.count.bad,0);
  assert.equal(audit.carry.length,2);
  assert(audit.carry.every(t=>t.iou>=.9));
  assert(audit.carry[0].contact&&!audit.carry[1].contact&&audit.carry[1].signal.studyOnly);
  for(const feed of ['primary','october','regression','august']){
    const report=get(feed+'.json');assert.equal(report.signature,signature);
    for(const run of report.runs){
      assert.deepEqual(summary(run.ledger),run.metrics);
      for(const t of run.ledger){
        assert(t.rr>=2&&t.formed<=t.anchorTime&&t.entryTime>=t.confirmed);
        assert(t.signal.time+60===t.confirmed&&t.confirmed>=t.anchorTime+420);
      }
    }
  }
  const [a,b]=get('primary.json').runs;
  assert.deepEqual(a.ledger.map(v=>[v.entryTime,v.entry,v.tp,v.pnl]),b.ledger.map(v=>[v.entryTime,v.entry,v.tp,v.pnl]));
  assert.equal(a.ledger.filter((v,i)=>v.sl!==b.ledger[i].sl).length,1);
});

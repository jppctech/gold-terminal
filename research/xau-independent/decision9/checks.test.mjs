import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {file,get} from './io.mjs';
import {get as r8} from '../structure8/io.mjs';
import {record,blocked,intersects,advanceLosses} from './failed.mjs';
import {select} from './choices.mjs';
import {playTicks} from './ticks.mjs';
const base={side:'long',time:300,low:100,high:104,formed:1200};
const trade={result:'loss',r:-1,exitTime:1501,zone:base};
const later={...base,time:1800,formed:2700,low:102,high:105};
test('A known stop blocks the source, contained bands and 50% overlaps in the same direction',()=>{
  const m=[];record(m,trade);
  assert.equal(blocked(m,base,3000).why,'Stopped origin');
  assert(blocked(m,{...base,low:200,high:201},3000));
  assert(blocked(m,{...base,time:0,low:101,high:102},3000));
  assert(blocked(m,{...base,time:0,low:102,high:106},3000));
  assert(!blocked(m,{...base,time:0,low:103,high:107},3000));
  assert(!blocked(m,{...base,side:'short'},3000));
  assert(!intersects({...base,time:0,low:104,high:107},base));
});
test('No rearm on a straddling M5, partial departure, future candle or a stale base',()=>{
  const m=[];record(m,trade);
  for(const t of [1500,1800])advanceLosses(m,{time:t,low:105,high:107});
  assert(blocked(m,later,3000));
  advanceLosses(m,{time:2100,low:104,high:108});
  assert(blocked(m,later,3000));
  advanceLosses(m,{time:2700,low:105,high:108});
  assert(blocked(m,later,2700));
  assert(!blocked(m,later,3000));
  assert(blocked(m,base,3000));
  assert(blocked(m,{...later,time:1500},3000));
});
test('Short protection uses the candle high. A day boundary alone cannot release the failed supply',()=>{
  const m=[];record(m,{...trade,zone:{...base,side:'short'}});
  const z={...later,side:'short'};
  advanceLosses(m,{time:3000,low:90,high:100});
  assert(blocked(m,z,87000));
  advanceLosses(m,{time:87000,low:90,high:99});
  assert(!blocked(m,z,87300));
});
test('Unresolved interruptions and wins teach no loss and a retired base expires',()=>{
  const m=[];
  for(const t of [null,{...trade,r:null},{...trade,result:'win',r:2},{...trade,result:'unverified'}])record(m,t);
  assert.equal(m.length,0);record(m,trade);
  for(let j=0;j<433;j++)advanceLosses(m,{time:1800+j*300,low:90,high:102});
  assert.equal(m.length,0);
});
test('A competing source and a competing width can win independently. A tie keeps incumbent geometry',()=>{
  const prior={...base,source:base.time,variant:'Wick'};
  const policy={blend:.5,lead:.25,edgeLead:1.5};
  const old={z:prior,old:1,edge:0,plain:0};
  const challenger={z:{...prior,high:105},band:{},old:0,edge:2,plain:2};
  const hit={origin:base};
  const v={hit,base:1,vs:1,incumbent:true,options:[old,challenger]};
  assert.equal(select([v],prior,policy).why,'Width');
  const q={hit,base:1.9,vs:1.9,incumbent:false,options:[{...challenger,z:{...prior,source:900}}]};
  assert.equal(select([v,q],prior,policy).why,'Candle');
  assert.equal(select([{...v,options:[old,{...challenger,edge:0,plain:0}]}],prior,policy).z,prior);
});
test('Tied millisecond quotes cannot fill the candle that confirmed the entry',()=>{
  const quotes=[60000,120000,120000,121999,122000,122000,122001];
  const buf=Buffer.from(new Float64Array(quotes.flatMap((t,i)=>[t,100+i,101+i])).buffer);
  const fills=[];
  const e={
    createBotState:()=>({fives:[]}),
    processMinute(s,b){s.order={confirmed:b.time+60}},
    processQuote(s,q){fills.push(q);s.order=null},
    interruptBot(){throw Error('Unexpected interruption')}
  };
  const {stats}=playTicks(buf,e,()=>{});
  assert.equal(stats.ties,2);
  assert.deepEqual(fills,[{time:122,bid:105,ask:106}]);
});
const local={skip:!existsSync(file('gpu.json'))};
test('Every preference group gives one vote and every fold excludes its held labels',local,()=>{
  const train=JSON.parse(gunzipSync(readFileSync(file('training.gz')))),meta=get('meta.json');
  const labels=r8('review.json').byMonth.list;
  for(const head of ['source','compete','width','shape']){
    const keys=meta.trace[['source','compete'].includes(head)?'source':'width'];
    assert.equal(keys.length,train[head].length);assert.equal(new Set(keys).size,keys.length);
    for(const [i,g] of train[head].entries()){
      assert.equal(g.y.length,g.x.length);
      assert(Math.abs(g.y.reduce((a,b)=>a+b,0)-1)<1e-9);
      const r=labels.find(o=>o.id===keys[i]);
      for(const [j,f] of meta.folds.entries()){
        if(f.endsWith(r.month)||((f==='forward'||f.startsWith('dev'))&&r.month>='2026'))assert.equal(g.mask[j],0);
      }
    }
  }
});
test('R8 reproduces the previous 16-day result and R9 suppresses the Nov 12 duplicate',
 {skip:!existsSync(file('primary.json'))},()=>{
  const [a,g,c,b]=get('primary.json').runs;
  assert.deepEqual(a.metrics,r8('primary.json').runs[1].metrics);
  assert.equal(a.repeat,1);assert.equal(g.repeat,0);assert.equal(c.repeat,1);assert.equal(b.repeat,0);
  const t=Date.parse('2026-11-12T04:50:00+05:30')/1000;
  assert(b.decisions.some(v=>v.action==='Blocked'&&v.source===t&&v.reason==='Stopped origin'));
  assert.equal(b.parts.flatMap(p=>p.ledger).filter(z=>z.source===t).length,1);
});
test('The frozen R8 journal, CPU comparison and both R9 control sets are intact',local,async()=>{
  const v=get('review.json');
  assert.equal(v.signature,(await import('./freeze.mjs')).freeze().signature);
  assert.deepEqual(v.journal.R8.count,r8('review.json').journal.R8.count);
  assert.equal(v.journal.R9.count.bad,0);
  assert.equal(v.later.list.length,30);assert.equal(v.byMonth.list.length,123);
});

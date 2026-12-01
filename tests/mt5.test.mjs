import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {openMT5Store} from '../server/mt5-store.mjs';import {startMT5} from '../server/mt5-provider.mjs';import {EventEmitter} from 'node:events';import {PassThrough} from 'node:stream';
const t=1704067200;const bar=(time,close=2001)=>({time,open:2000,high:Math.max(close,2002),low:1999,close,tick_volume:5,spread:20,real_volume:0});
function setup(){const db=new DatabaseSync(':memory:'),s=openMT5Store(db);s.bind('Demo|XAUUSD|bid');return {db,s};}
test('MT5 native history has real pagination, gaps and forming-bar upserts',()=>{const {db,s}=setup();try{s.saveBars('5m',[bar(t),bar(t+300),bar(t+900)]);s.saveBars('5m',[bar(t+900,2010)]);assert.deepEqual(s.candles('5m',2,t+1000).map(b=>b.time),[t+300,t+900]);assert.equal(s.candles('5m',1,t+1000)[0].close,2010);assert.deepEqual(s.candles('5m',2,t+300).map(b=>b.time),[t]);}finally{db.close();}});
test('MT5 derived 45m uses native 15m and preserves true OHLC and volume',()=>{const {db,s}=setup();try{s.saveBars('15m',[bar(t,2002),bar(t+900,2010),bar(t+1800,2003)]);const [b]=s.candles('45m',1,t+2700);assert.equal(b.high,2010);assert.equal(b.close,2003);assert.equal(b.samples,15);assert.equal(b.source,'mt5-aggregated');}finally{db.close();}});
test('MT5 monthly aggregation and native session timestamps',()=>{const {db,s}=setup();try{s.saveBars('1M',[bar(t),bar(Date.UTC(2024,1,1)/1000,2005),bar(Date.UTC(2024,2,1)/1000,2008)]);assert.equal(s.candles('3M',1,Date.UTC(2024,3,1)/1000)[0].close,2008);s.saveBars('1D',[bar(t+7200)]);assert.equal(s.candles('1D',1,t+86400)[0].time,t+7200);}finally{db.close();}});
test('MT5 refuses broker mixing and invalid candles before any writes',()=>{const {db,s}=setup();try{assert.throws(()=>s.bind('Other|XAUUSD|bid'));assert.throws(()=>s.saveBars('5m',[bar(t),{...bar(t+300),low:9000}]));assert.equal(s.coverage().length,0);}finally{db.close();}});
test('millisecond quotes stay distinct and latest is ordered',()=>{const {db,s}=setup();try{for(const [ms,p] of [[2,2002],[1,2001]])s.ingest({time:t,time_msc:t*1000+ms,price:p,bid:p,ask:p+.2,receivedAt:t*1000+ms});assert.equal(s.latest().price,2002);assert.equal(db.prepare('SELECT count(*) n FROM mt5_quotes').get().n,2);}finally{db.close();}});
test('MT5 independent workers import candles and emit quotes without cross-lane restart',async()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db),events=[],children={};
 const fake=(_python,args)=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>{child.killed=true;};children[args.at(-1)]=child;return child;};
 const feed=startMT5(s,e=>events.push(e),{spawnProcess:fake});const send=(role,m)=>children[role].stdout.write(JSON.stringify(m)+'\n');
 const hello={type:'hello',feed:'Demo|XAUUSD|bid',symbol:'XAUUSD',basis:'bid',contractSize:100};
 try{send('history',{type:'bars',frame:'5m',rows:[bar(t)]});assert.equal(s.coverage().length,0);send('live',hello);send('history',hello);send('history',{type:'bars',frame:'1m',rows:[bar(t)]});send('live',{type:'quote',quote:{time:t,time_msc:t*1000,price:2000,bid:2000,ask:2000.2,receivedAt:t*1000}});assert.equal(s.coverage()[0].frame,'1m');assert.equal(events.at(-1).quote.price,2000);assert.equal(feed.state.contractSize,100);send('history',{type:'health',connected:false,error:'History unavailable'});assert.equal(feed.state.connected,true);assert.equal(feed.state.historyBridgeError,'History unavailable');await new Promise(r=>setTimeout(r,300));assert.ok(events.some(e=>e.type==='history'&&e.frames.includes('1m')));assert.equal(children.live.killed,undefined);}finally{feed.stop();for(const c of Object.values(children)){c.stdout.end();c.stderr.end();}db.close();}
});
test('history watchdog does not kill the live worker',async()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db),children={};
 const feed=startMT5(s,()=>{},{liveTimeout:60000,historyTimeout:50,spawnProcess:(_p,args)=>{const c=new EventEmitter();c.stdout=new PassThrough();c.stderr=new PassThrough();c.kill=()=>{c.killed=true;};children[args.at(-1)]=c;return c;}});
 try{children.live.stdout.write(JSON.stringify({type:'hello',feed:'Demo|XAUUSD|bid'})+'\n');await new Promise(r=>setTimeout(r,300));assert.equal(children.history.killed,true);assert.equal(children.live.killed,undefined);assert.equal(feed.state.connected,true);assert.match(feed.state.historyBridgeError,/timed out/);}finally{feed.stop();for(const c of Object.values(children)){c.stdout.end();c.stderr.end();}db.close();}
});

test('offset-shifted monthly bars map to true calendar 3M and 1Y without 1-month skew or pagination loops',()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db);
 s.bind('MetaQuotes-Demo|XAUUSD|bid|offset=7200');
 try{
  const m=(y,mo,c)=>({time:Date.UTC(y,mo,1)/1000-7200,open:c-1,high:c+2,low:c-2,close:c,tick_volume:10,spread:20,real_volume:0});
  s.saveBars('1M',[m(2025,9,3900),m(2025,10,4000),m(2025,11,4100),m(2026,0,4300),m(2026,1,4500),m(2026,2,4600),m(2026,3,4700)]);
  const q=s.candles('3M',10,Date.UTC(2026,5,1)/1000);
  assert.deepEqual(q.map(x=>[x.time,x.open,x.close]),[
   [Date.UTC(2025,9,1)/1000,3899,4100],
   [Date.UTC(2026,0,1)/1000,4299,4600],
   [Date.UTC(2026,3,1)/1000,4699,4700]
  ]);
  const prev=s.candles('3M',10,Date.UTC(2026,0,1)/1000);
  assert.equal(prev.length,1);
  assert.equal(prev[0].time,Date.UTC(2025,9,1)/1000);
  const yr=s.candles('1Y',10,Date.UTC(2026,5,1)/1000);
  assert.deepEqual(yr.map(x=>[x.time,x.open,x.close]),[
   [Date.UTC(2025,0,1)/1000,3899,4100],
   [Date.UTC(2026,0,1)/1000,4299,4700]
  ]);
 }finally{db.close();}
});

test('45m derived pagination never truncates boundary buckets or skips 15m bars',()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db);
 s.bind('Demo|XAUUSD|bid');
 try{
  const base=Date.UTC(2026,0,1)/1000;
  const rows=Array.from({length:9},(_,i)=>bar(base+i*900,2000+i));
  s.saveBars('15m',rows);
  const page1=s.candles('45m',2,base+9*900);
  assert.equal(page1.length,2);
  assert.deepEqual(page1.map(x=>x.time),[base+2700,base+5400]);
  const page2=s.candles('45m',2,page1[0].time);
  assert.equal(page2.length,1);
  assert.equal(page2[0].time,base);
  assert.equal(page2[0].close,2002);
 }finally{db.close();}
});

test('mt5_quotes retention pruning keeps recent ticks and pre-2000 bars are accepted',()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db);
 s.bind('Demo|XAUUSD|bid');
 try{
  const oldTime=Date.UTC(1998,5,1)/1000;
  s.saveBars('1M',[bar(oldTime,2005)]);
  assert.equal(s.candles('1M',5,oldTime+86400)[0].time,oldTime);
  const nowMs=1796137260000;
  s.ingest({time:Math.floor((nowMs-72*3600000)/1000),time_msc:nowMs-72*3600000,price:2000,bid:2000,ask:2000.2,receivedAt:nowMs});
  s.ingest({time:Math.floor(nowMs/1000),time_msc:nowMs,price:2005,bid:2005,ask:2005.2,receivedAt:nowMs});
  assert.equal(s.pruneQuotes(48),1);
  assert.equal(s.latest().price,2005);
  assert.equal(db.prepare('SELECT count(*) n FROM mt5_quotes').get().n,1);
 }finally{db.close();}
});

test('history worker receives coverage, on-demand backfill commands, and exhausted state',async()=>{
 const db=new DatabaseSync(':memory:'),s=openMT5Store(db),children={},written=[];
 const fake=(_p,args)=>{const c=new EventEmitter();c.stdout=new PassThrough();c.stderr=new PassThrough();c.stdin=new PassThrough();c.stdin.on('data',d=>written.push(...d.toString().trim().split('\n').map(JSON.parse)));c.kill=()=>{c.killed=true;};children[args.at(-1)]=c;return c;};
 const feed=startMT5(s,()=>{},{spawnProcess:fake,pruneIntervalMs:0});
 try{
  children.history.stdout.write(JSON.stringify({type:'hello',feed:'Demo|XAUUSD|bid'})+'\n');
  await new Promise(r=>setTimeout(r,20));
  assert.equal(written[0].type,'coverage');
  assert.equal(feed.requestOlder('45m',t,2000),true);
  await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(written.at(-1),{type:'backfill',frame:'15m',before:t,count:2000});
  children.history.stdout.write(JSON.stringify({type:'exhausted',frame:'15m'})+'\n');
  await new Promise(r=>setTimeout(r,20));
  assert.equal(feed.isExhausted('45m'),true);
  assert.equal(feed.requestOlder('45m',t-900,2000),false);
 }finally{feed.stop();for(const c of Object.values(children)){c.stdout.end();c.stderr.end();c.stdin.end();}db.close();}
});

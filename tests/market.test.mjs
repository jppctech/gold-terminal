import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {openStore} from '../server/db.mjs';import {bucket,nextBucket,FRAMES,mergeBars,parseQuote,position,validOHLC} from '../lib/market.mjs';import {sma,ema,rsi,indicator,heikin,INDICATORS} from '../lib/indicators.mjs';import {startFeed,isClosedSpotTime} from '../server/feed.mjs';
const sec=s=>Date.parse(s)/1000,base=sec('2026-11-23T12:00:00Z');
const q=(time,price)=>({time,price,receivedAt:time*1000+100,raw:{symbol:'XAU',currency:'USD',price,updatedAt:new Date(time*1000).toISOString()}});
function withStore(fn){const dir=mkdtempSync(join(tmpdir(),'aurum-'));const s=openStore(dir);try{return fn(s);}finally{s.db.close();rmSync(dir,{recursive:true,force:true});}}
test('all 22 frames have correct monotonic UTC boundaries',()=>{assert.equal(FRAMES.length,22);for(const f of FRAMES){const t=bucket(base+31,f);assert.ok(t<=base+31);assert.ok(nextBucket(t,f)>base+31);assert.equal(bucket(nextBucket(t,f),f),nextBucket(t,f));}assert.equal(bucket(sec('2026-11-29T12:00:00Z'),'1W'),sec('2026-11-23T00:00:00Z'));assert.equal(bucket(sec('2026-11-23T12:00:00Z'),'3M'),sec('2026-10-01T00:00:00Z'));});
test('quote validation rejects malformed and future data',()=>{assert.equal(parseQuote(q(base,4100).raw,base*1000).price,4100);assert.throws(()=>parseQuote({...q(base,4100).raw,symbol:'BTC'}));assert.throws(()=>parseQuote(q(base+61,4100).raw,base*1000));assert.throws(()=>parseQuote(q(base,0).raw));});
test('duplicate and out-of-order observations preserve chronological OHLC',()=>withStore(s=>{s.ingest(q(base+30,4110));s.ingest(q(base,4100));assert.equal(s.ingest(q(base,9999)),false);const [b]=s.candles('1m',1,base+59);assert.deepEqual([b.open,b.high,b.low,b.close,b.samples],[4100,4110,4100,4110,2]);assert.equal(s.latest().price,4110);}));
test('no empty intervals fabricated',()=>withStore(s=>{s.ingest(q(base,4100));s.ingest(q(base+600,4110));assert.equal(s.candles('1m',20,base+601).length,2);}));
test('provider 5m replaces overlapping snapshots but never contaminates 1m',()=>withStore(s=>{s.ingest(q(base,4100));s.ingest(q(base+30,4110));s.saveOfficial('5m',base,{open:4099,high:4120,low:4080,close:4105});const [b]=s.candles('5m',1,base+300);assert.equal(b.source,'provider');assert.equal(b.high,4120);assert.equal(s.candles('1m',5,base+300)[0].high,4110);}));
test('daily provider bars replace overlapping intraday rows in higher frames',()=>withStore(s=>{const day=bucket(base,'1D');s.ingest(q(base,4100));s.saveOfficial('5m',base,{open:4099,high:4120,low:4080,close:4105});s.saveOfficial('1D',day,{open:4000,high:4200,low:3990,close:4150});const [b]=s.candles('1W',1,day+86400);assert.equal(b.open,4000);assert.equal(b.close,4150);assert.equal(b.parts,1);}));
test('quota is shared, rolling and persisted across reopen',()=>{const dir=mkdtempSync(join(tmpdir(),'aurum-'));let s=openStore(dir);const now=Date.now();for(let i=0;i<10;i++)assert.ok(s.reserve(i%2?'history':'ohlc',now));assert.equal(s.reserve('ohlc',now),null);s.db.close();s=openStore(dir);assert.equal(s.reserve('history',now+3599999),null);assert.ok(s.reserve('history',now+3600001));s.db.close();rmSync(dir,{recursive:true,force:true});});
test('long and short risk math, invalid geometry',()=>{assert.equal(position('long',4100,4098,4114,2).rr,7);assert.equal(position('short',4100,4102,4086,2).profit,28);assert.equal(position('long',4100,4101,4114),null);assert.equal(position('short',4100,4100,4090),null);});
test('indicator warmups and finite output',()=>{assert.deepEqual(sma([1,2,3,4],3),[null,null,2,3]);assert.deepEqual(ema([1,2,3,4],3),[null,null,2,3]);assert.equal(rsi(Array(20).fill(7),14).at(-1),50);assert.equal(rsi(Array.from({length:20},(_,i)=>i+1),14).at(-1),100);const b=Array.from({length:90},(_,i)=>({time:base+i*60,open:4100+i,high:4102+i,low:4099+i,close:4101+i,samples:2,source:'sampled'}));for(const [id,,n] of INDICATORS){for(const s of indicator(id,b,n||14)){assert.ok(s.data.length,id);assert.ok(s.data.every(x=>Number.isFinite(x.value)),id);}}assert.ok(heikin(b).every(validOHLC));});
test('short indicator datasets never generate invalid values',()=>{const b=[{time:base,open:1,high:2,low:1,close:2,samples:1,source:'sampled'}];for(const [id,,n] of INDICATORS)for(const s of indicator(id,b,n||14))assert.ok(s.data.every(x=>Number.isFinite(x.value)));});
test('mock live feed persists raw payload, broadcasts, never needs history key',async()=>{const dir=mkdtempSync(join(tmpdir(),'aurum-'));const s=openStore(dir);let feed;try{const event=await new Promise(resolve=>{feed=startFeed(s,resolve,{key:'',fetcher:async(url)=>{assert.ok(url.endsWith('/price/XAU'));return new Response(JSON.stringify(q(base,4100).raw),{headers:{'cache-control':'max-age=30'}});}});});assert.equal(event.type,'quote');assert.equal(event.quote.price,4100);assert.equal(s.latest().raw.symbol,'XAU');}finally{feed.stop();s.db.close();rmSync(dir,{recursive:true,force:true});}});
test('1m provider bars replace local samples and are used in 2m and 3m',()=>withStore(s=>{s.ingest(q(base,4100));s.saveOfficial('1m',base,{open:4099,high:4120,low:4080,close:4105});s.ingest(q(base+60,4112));const [b]=s.candles('2m',1,base+120);assert.equal(b.source,'mixed');assert.equal(b.high,4120);assert.equal(b.close,4112);assert.equal(b.parts,2);assert.equal(s.candles('30s',4,base+120)[0].high,4100);}));

test('seek collects stored candles across multi-day weekend closures without fabricating intervals',()=>withStore(s=>{
 const fri=sec('2026-11-27T20:00:00Z'),mon=sec('2026-11-30T10:00:00Z');
 s.ingest(q(fri,4000));
 s.ingest(q(fri+300,4005));
 s.ingest(q(mon,4020));
 const bars=s.candles('5m',3,mon+300,true);
 assert.deepEqual(bars.map(b=>b.time),[fri,fri+300,mon]);
}));

test('workspace table persists and WAL checkpoint helper runs cleanly',()=>withStore(s=>{
 s.workspace('mt5',{frame:'15m',drawings:[]});
 assert.deepEqual(s.workspace('mt5').data,{frame:'15m',drawings:[]});
 const cp=s.checkpoint('TRUNCATE');
 assert.equal(cp.busy,0);
}));

test('spot closure heuristic skips Fri 22:00 UTC through Sun 21:59 UTC',()=>{
 assert.equal(isClosedSpotTime(sec('2026-11-27T21:59:00Z')),false);
 assert.equal(isClosedSpotTime(sec('2026-11-27T22:00:00Z')),true);
 assert.equal(isClosedSpotTime(sec('2026-11-28T12:00:00Z')),true);
 assert.equal(isClosedSpotTime(sec('2026-11-29T21:59:00Z')),true);
 assert.equal(isClosedSpotTime(sec('2026-11-29T22:00:00Z')),false);
});

test('failed Gold API history request does not skip cursor timestamp',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aurum-hist-'));const s=openStore(dir);let feed;
 try{
  let ohlcCalls=0;
  feed=startFeed(s,()=>{},{key:'test-key',fetcher:async(url)=>{
   if(url.includes('/price/XAU'))return new Response(JSON.stringify(q(base,4100).raw));
   ohlcCalls++;
   return new Response('err',{status:500});
  }});
  await new Promise(r=>setTimeout(r,1200));
  assert.ok(ohlcCalls>=1);
  assert.equal(s.meta('cursor:5m'),null);
 }finally{feed.stop();s.db.close();rmSync(dir,{recursive:true,force:true});}
});

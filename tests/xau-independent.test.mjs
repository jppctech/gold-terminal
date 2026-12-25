import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makePivots,updateBook} from '../lib/xau-structure.mjs';
import {compileIndependent,makeScanner,protectedShelf} from '../lib/xau-independent.mjs';
import {exitOnBar} from '../research/xau-independent/minutes.mjs';
import {overlap} from '../lib/xau-policy.mjs';

const artifact=JSON.parse(readFileSync(new URL('../research/xau-independent/weights.json',import.meta.url)));
const model=compileIndependent(artifact);
const start=Date.parse('2025-03-03T04:00:00Z')/1000;
const bar=(time,open,high,low,close)=>({time,open,high,low,close});
const five=values=>values.map((v,i)=>bar(start+i*300,...v));
const sample=five([[100,102,99,101],[101,103,100,102],[102,102,96,99],[99,105,98,103],[103,106,102,105]]);

test('numeric artifacts validate schema, finite scores and CPU/GPU probes',()=>{
  for(let i=0;i<artifact.folds.length;i++) assert.doesNotThrow(()=>compileIndependent(artifact,i));
  const bad=structuredClone(artifact);
  bad.folds[0].width[0]=NaN;
  assert.throws(()=>compileIndependent(bad),/coefficients/);
  const wrong=structuredClone(artifact);
  wrong.probes.intent+=.1;
  assert.throws(()=>compileIndependent(wrong),/Parity/);
  assert.throws(()=>compileIndependent({...artifact,fields:{}}));
  assert.throws(()=>model.width([]));
  assert.deepEqual(Object.keys(artifact.folds[0]).sort(),['buffer','cut','direction','intent','source','target','width']);
});

test('no pivot before two closed right bars, no refit on return, invariant to date and price shifts',()=>{
  const book={pivots:[],hist:[]};
  for(const b of sample.slice(0,4)) assert.deepEqual(updateBook(book,b,model).formed,[]);
  const z=updateBook(book,sample.at(-1),model).formed.find(z=>z.side==='long');
  assert.equal(z.formed,start+1500);
  const frozen=[z.low,z.high,z.variant];
  updateBook(book,bar(start+1500,105,107,95,102),model);
  assert.deepEqual([z.low,z.high,z.variant],frozen);
  const shifted=sample.map(b=>bar(b.time+86400,b.open+500,b.high+500,b.low+500,b.close+500));
  const moved=makePivots(shifted,model).find(z=>z.side==='long');
  assert.equal(moved.variant,z.variant);
  assert(Math.abs(moved.low-z.low-500)<1e-7&&Math.abs(moved.high-z.high-500)<1e-7);
  assert.equal(makePivots([...sample.slice(0,4),{...sample[4],time:start+1800}],model).length,0);
  assert.throws(()=>updateBook(book,sample[4],model),/Unordered/);
  assert.equal(overlap({low:100,high:110},{low:101,high:110}),.9);
});

test('protected shelf uses clustered closes, leaves unconfirmed spikes alone and respects symmetry',()=>{
  const hist=five([[104,106,100.5,101],[101,105,100.3,104],[102,106,100,104],
    [104,113,103,112],[112,114,108,110]]);
  assert.equal(protectedShelf(hist.slice(0,4),'short'),null);
  assert.equal(protectedShelf(hist,'short').price,101);
  const flipped=hist.map(b=>bar(b.time,300-b.open,300-b.low,300-b.high,300-b.close));
  assert.equal(protectedShelf(flipped,'long').price,199);
  hist[4].low=100.5;
  assert.equal(protectedShelf(hist,'short'),null);
});

test('a fresh bid must still clear the confirming high and time / data gaps cancel',()=>{
  const bot=makeScanner(model),s=bot.createBotState();
  s.order={confirmed:start,side:'long',prior:110};
  bot.processQuote(s,{time:start+.1,bid:110,ask:110.5});
  assert.equal(s.position,null);
  assert.equal(s.order,null);
  assert.match(s.lastDecision,/break/);
  bot.processMinute(s,bar(start,109,111,108,110),{live:true});
  s.pending={side:'long'};
  bot.processMinute(s,bar(start+120,110,112,109,111),{live:true});
  assert.equal(s.pending,null);
  assert(!bot.canEnter(Date.parse('2026-01-01T23:30:00+05:30')/1000));
  assert(bot.canEnter(Date.parse('2026-01-02T06:00:00+05:30')/1000));
});

test('M1 pulls back to original zone then needs a new two-bar break after excess risk',()=>{
  const bot=makeScanner(model),s=bot.createBotState();
  s.pending={side:'long',zone:{low:100,high:101},minute:0,extreme:100,target:{price:124},
    retry:{waiting:true,stop:99,away:true,after:start+.25},reason:'test'};
  const advance=(i,o,h,l,c)=>bot.processMinute(s,bar(start+i*60,o,h,l,c),{live:true});
  advance(0,101,102,100,102);
  assert(s.pending.retry.waiting);
  advance(1,102,103,102,102.5);
  assert(s.pending.retry.waiting);
  advance(2,102,103,100.5,102);
  assert(!s.pending.retry.waiting);
  assert.equal(s.order,null);
  advance(3,102,105,102,104);
  assert.equal(s.order.confirmed,start+240);
  assert.equal(s.order.prior,103);
});

test('M1 auxiliary replay never resolves a double hit, shorts exit at ask',()=>{
  const row={bar:{low:99.9,high:103},askLow:100.2,askHigh:103.3};
  assert.equal(exitOnBar({side:'long',sl:100,tp:103},row),'ambiguous');
  const p={side:'short',sl:103.35,tp:100};
  assert.equal(exitOnBar(p,row),null);
  assert.equal(exitOnBar(p,row,.10),103.35);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {belowDemand,checkLong} from './trap.mjs';
import {epoch} from '../../xau-coach/tape.mjs';

const book=JSON.parse(readFileSync(new URL('../../xau-trade-journal/43-44.json',import.meta.url)));
const [first,second]=book.trades;
const bar=([label,open,high,low,close])=>({time:epoch(book.date+' '+label),open,high,low,close});
const [previous,rejection]=second.m5.map(bar),minutes=second.m1.map(bar),zone=Object.freeze(book.demand);
const now=epoch(book.date+' 14:19');
const run=(m=minutes,t=now,b=rejection)=>belowDemand(zone,previous,b,m,t);
test('Markings retain original band and distinct risk boxes',()=>{
  assert.equal(first.zone,second.zone);
  assert(first.entry>zone.high && second.entry<zone.low && second.sl<rejection.low);
  for(const r of book.trades){
    assert.equal(+(r.entry-r.sl).toFixed(2),r.risk);
    assert.equal(+((r.tp-r.entry)/r.risk).toFixed(2),r.plannedR);
    assert.equal(r.realizedR,null);
  }
});
test('A closed M1 clears the fixed rejection high while still below original demand',()=>{
  assert.equal(run(minutes.slice(0,3)),null);
  assert.equal(run(minutes,now-1),null);
  assert.deepEqual(run(),{kind:'fixed-M5-high-below-demand',reference:3643.27,minute:4,confirmed:now,
    close:3643.29,rolling:false,studyOnly:true});
  assert.deepEqual(run(minutes.slice(0,4)),run());
  assert.equal(minutes.findIndex((b,i)=>i>0&&b.close>b.open&&b.close>minutes[i-1].high),8);
});
test('No wick-only, equality, red close, fresh low, gap, prior break or full recovery shortcuts',()=>{
  for(const changes of [{close:3643.27},{open:3643.5},{time:now},{low:3640.33},{high:3645,close:3644.8}]){
    assert.equal(run([...minutes.slice(0,3),{...minutes[3],...changes}]),null);
  }
  assert.equal(run(minutes.slice(1)),null);
  assert.equal(run(minutes,now,{...rejection,low:previous.low}),null);
  assert.equal(run(minutes,now,{...rejection,close:previous.low}),null);
});
test('Validate the quote and 2R independently from pattern recognition',()=>{
  const q={time:now+.089,bid:3643.29,ask:3643.44};
  const check=v=>checkLong(run(),{...q,...v},second.sl,second.tp);
  assert(check({}).passesRisk);
  assert(!check({bid:3646.59,ask:3646.74}).passesRisk);
  for(const change of [{time:now-1},{time:now+60},{ask:3643.23},{bid:3643.27}])assert.equal(check(change),null);
});

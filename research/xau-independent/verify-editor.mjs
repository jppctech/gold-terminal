// Rebuild each suggestion from a tape that ends at that test, including
// the prior session's warm-up for early Monday formations.
import assert from 'node:assert/strict';
import {read,bars} from './journal.mjs';
import {propose} from './proposals.mjs';
import {same} from './feedback.mjs';
const {rows}=read('editor-data.json');
let fresh=0,alternatives=0,minutes=0;
const pack=({time,open,high,low,close})=>[time,open,high,low,close];
for(const r of rows){
  const m1=bars('1m',r.anchor,r.anchor+240);
  assert.equal(m1.length,5,r.name);
  assert.deepEqual(m1.map(pack),r.one.filter(o=>o[0]>=r.anchor&&o[0]<r.anchor+300),r.name);
  minutes+=m1.length;
  if(r.kind!=='proposal')continue;
  const origin=Math.min(r.zone.source,r.alternative?.source??Infinity);
  const tape=bars('5m',origin-7*86400,r.anchor);
  const start=tape.findIndex(b=>b.time===origin);
  assert.ok(start>=18,r.name);
  assert.equal(tape.at(-1).time,r.anchor);
  const candidates=propose(tape.slice(start-18)).filter(c=>c.anchor===r.anchor);
  const selected=candidates.find(c=>same(c.zone,r.zone));
  assert.ok(selected,r.name);
  for(const key of ['category','method','defended','peak','intervening','visits','recovery'])
    assert.deepEqual(selected[key],r[key],r.name+' '+key);
  if(r.alternative){
    assert.ok(candidates.some(c=>same(c.zone,r.alternative)),r.name+' alternative');
    alternatives++;
  }
  fresh++;
}
console.log({cases:rows.length,verifiedTestMinutes:minutes,reproducedThroughTest:fresh,alternatives});

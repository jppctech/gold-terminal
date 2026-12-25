// Local diagnostic only. The model never reads this presentation data.
import {writeFileSync,readFileSync} from 'node:fs';
import {file,cases,read,bars} from './journal.mjs';
import {epoch} from '../xau-coach/tape.mjs';
import assert from 'node:assert/strict';
const review=read('review.json');
const examples=review.rows.map((r,i)=>{
  const e=cases[i];
  assert.equal(e.id,r.id);
  const a=e.testBar.time;
  const start=Math.min(e.source.time,...[r.held,r.unfiltered].map(o=>o.selection?epoch(o.selection.origin):a))-1800;
  const candles=bars('5m',start,a).map(b=>[b.time,b.open,b.high,b.low,b.close]);
  assert(candles.some(b=>b[0]===e.source.time) && candles.at(-1)[0]===a);
  const m=bars('1m',a+300,a+300+60*Math.max(20,e.minute||0)).map(b=>[b.time,b.open,b.high,b.low,b.close]);
  const {id,kind,eligible,label,primary,expected,held,unfiltered}=r;
  return {id,kind,eligible,label,primary,expected,held,unfiltered,candles,m,lesson:e.lesson,anchor:a};
});
const template=readFileSync(file('review-template.html'),'utf8');
const output=template.replace('/*DATA*/[]',()=>JSON.stringify(examples).replaceAll('<','\\u003c'));
writeFileSync(file('zone-review.html'),output);
console.log('Exported',examples.length,'cases');

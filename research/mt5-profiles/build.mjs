// Generate a self-contained local report. Validate against the measured daily
// and minute totals before presenting the sample as verified.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { profile, reactions } from './profile.mjs';
import { toVolumeFootprint } from './legacy-footprint.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const days=JSON.parse(read('sessions.json'));
const sum=(items,get)=>items.reduce((n,v)=>n+get(v),0);
assert(days.length);
const widths=[50,100,200];
for (const [idx,day] of days.entries()) {
  assert(!idx || day.date>days[idx-1].date);
  assert.equal(day.bids+day.askOnly, day.all);
  assert.equal(day.up+day.down+day.neutral,day.bids);
  assert.equal(day.dailyTicks,day.bids);
  assert.equal(day.minuteTicks,day.bids);
  assert.equal(day.m1PriceMismatch+day.m1CountMismatch,0);
  assert.equal(day.trades+day.last+day.size+day.buy+day.sell+day.minuteReal,0,
    'Feed fields changed. Reassess real volume and trade flags before reusing the study.');
  assert.equal(day.minutes,day.bars.length*30);
  for (const [i,b] of day.bars.entries()) {
    assert.equal(b.block,day.bars[0].block+i);
    assert.equal(sum(b.rows,r=>r[1]),b.n);
    assert.equal(sum(b.rows,r=>r[2]),b.delta);
    assert(b.rows.every(([price,n,d])=>n>0 && Math.abs(d)<=n && price*50<=b.h && (price+1)*50>b.l));
  }
  for(const width of widths) {
    const {rows,volume,time}=profile(day,width);
    assert.equal(sum(rows,r=>r.ticks),day.bids);
    assert.equal(sum(rows,r=>r.delta),day.up-day.down);
    assert(rows.every(r=>r.tpo===new Set(r.blocks).size && r.tpo<=day.bars.length));
    for(const [area,key] of [[volume,'ticks'],[time,'tpo']]){
      assert(area.low<=rows[area.peak].low && area.high>rows[area.peak].low);
      assert(area.share>=.7 && area.share<=1);
      assert.equal(rows[area.peak][key],Math.max(...rows.map(r=>r[key])));
    }
  }
}
for(const width of widths){
  const events=days.flatMap((d,i)=>reactions(d,i?profile(days[i-1],width):null));
  console.log('Row cents',width,'rejections',events.length,'follow-through',events.filter(e=>e.follow).length);
}
const bars=days.flatMap(d=>d.bars);
const fp=toVolumeFootprint(bars.map(b=>({open:b.o/100,high:b.h/100,low:b.l/100,close:b.c/100,tick_volume:b.n})));
const audit={
  updates:sum(bars,b=>b.n),assigned:sum(fp.flatMap(b=>b.levels),r=>r.buy+r.sell),
  opposite:fp.filter((f,i)=>f.delta*bars[i].delta<0).length,blocks:bars.length
};
console.log(audit);
const html=read('index.template.html')
  .replace('<!--MARK-->',()=>read('../../public/tickspire.svg'))
  .replace('/*DATA*/',()=>JSON.stringify(days).replaceAll('<','\\u003c'))
  .replace('/*CODE*/',()=>read('profile.mjs').replaceAll('export function','function')+
    '\nconst audit='+JSON.stringify(audit)+';\n'+read('report.js'));
writeFileSync(new URL('report.html',import.meta.url),html);
console.log('Saved report.html for',days.length,'verified sessions.');

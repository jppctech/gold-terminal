import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fields,compile,families,propose,view} from '../research/xau-independent/custom/bands.mjs';
import {at} from '../research/xau-independent/feedback.mjs';
const raw=name=>JSON.parse(readFileSync(at(name)));
const data=raw('editor-data.json'),layer=raw('editor-custom.json');
const weights=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.map(()=>0)]));
const fake={fields,version:2,digest:'0'.repeat(64),folds:{all:weights}};
const model=compile(fake);
const r=id=>data.rows.find(o=>o.name===id);
const option=(a,m)=>a.flatMap(g=>g.options).find(o=>o.method===m);
test('outer half keeps the odd cent on supply and demand, with mirrored bounds',()=>{
  const {bars,side,j}=view(r('Z184'));
  const long=option(families(bars,j,side),'Outer half');
  assert.deepEqual([long.zone.low,long.zone.high],[3332.52,3334.33]);
  const inverse=bars.map(({time,open,high,low,close})=>({time,open:9999-open,low:9999-high,high:9999-low,close:9999-close}));
  const short=option(families(inverse,j,'short'),'Outer half');
  assert.deepEqual([short.zone.low,short.zone.high],[6664.67,6666.48]);
  assert.equal(short.formed,bars[j+2].time+300);
  assert.equal(families(bars.slice(0,j+2),j,side).length,0);
  const gap=structuredClone(bars);gap[j+2].time+=300;
  assert.deepEqual(families(gap,j,side),[]);
});
test('a later wick cannot alter a prior formation, an incomplete retest or the wrong side',()=>{
  const {bars,j,side}=view(r('Z154'));
  const f=n=>families(bars.slice(0,n),j,side).flatMap(g=>g.options);
  const late=f(bars.length).find(t=>t.method==='Buffered wick'&&t.formed===bars[j].time+2400);
  assert(late);
  assert(!f(j+7).some(o=>o.zone.high===late.zone.high&&o.zone.low===late.zone.low));
  assert(f(j+8).some(o=>o.formed===late.formed&&o.zone.high===late.zone.high));
  assert.equal(late.zone.side,side);
  const chart=r('Z110'),changed=structuredClone(chart);
  for(const b of changed.five)if(b[0]>=chart.anchor)b.splice(1,4,10,10000,1,50);
  assert.deepEqual(propose(chart,model).options,propose(changed,model).options);
});
test('invalid or incomplete weights cannot load',()=>{
  assert.throws(()=>compile(fake,'missing'));
  for(const h of Object.keys(weights)){
    const x=structuredClone(fake);x.folds.all[h][0]=NaN;
    assert.throws(()=>compile(x));
  }
});
test('round two contains no answers, keeps all proposal sources causal and leaves journal views alone',()=>{
  assert.equal(layer.batch,data.digest);
  const all=Object.values(layer.rows);
  assert.equal(all.length,240);
  assert.equal(all.filter(t=>t.fold==='all').length,116);
  for(const row of data.rows){
    const entry=layer.rows[row.key];
    if(row.kind!=='proposal'){assert.equal(entry,undefined);continue;}
    assert.deepEqual(Object.keys(entry).sort(),['choices','fold']);
    if(entry.fold!=='all')assert.equal(entry.fold,new Date((row.anchor+19800)*1000).toISOString().slice(0,7));
    assert(entry.choices.length>=1&&entry.choices.length<=3);
    for(const {zone,method,formed} of entry.choices){
      assert(method&&zone.high>zone.low&&zone.side===row.zone.side);
      assert(row.five.some(b=>b[0]===zone.source));
      assert(zone.source+900<=formed&&formed<=row.anchor);
    }
  }
});

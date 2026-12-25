import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fields,compile,view,bands,propose,rankSources} from '../research/xau-independent/ranking/rank.mjs';
import {select,separation} from '../research/xau-independent/ranking/scanner.mjs';
import {compete,features,columns} from '../research/xau-independent/ranking/contest.mjs';
import {fields as structural} from '../lib/xau-structure.mjs';
import {fields as baseFields} from '../research/xau-independent/custom/bands.mjs';
import {matches,overlap} from '../research/xau-independent/refinement/engine.mjs';
import {at} from '../research/xau-independent/feedback.mjs';

const read=name=>JSON.parse(readFileSync(at(name)));
const data=read('editor-data.json'),review=read('editor-ranking.json');
const chart=id=>data.rows.find(r=>r.name===id);
const fake=(fields,version)=>({fields,version,digest:'0'.repeat(64),folds:{all:
  Object.fromEntries(Object.entries(fields).map(([k,names])=>[k,names.map(()=>0)]))}});
const base=fake(baseFields,2);
const model=compile(fake(fields,3),'all',base);
test('round 3 uses the corresponding exclusion fold, validates scores and rejects mismatched weights',()=>{
  const raw=fake(fields,3);
  assert.throws(()=>compile(raw,'2025-01',base));
  raw.folds.x=raw.folds.all;
  assert.throws(()=>compile(raw,'x',base));
  raw.folds.all.band[0]=NaN;
  assert.throws(()=>compile(raw));
  assert.throws(()=>compile(fake(baseFields,2)));
  for(const id of ['Z086','Z154','Z184','Z228']){
    const {bars,j,side}=view(chart(id));
    for(const t of bands(bars,j,side)){
      assert.equal(t.x.length,fields.band.length);
      assert(t.x.every(Number.isFinite));
    }
    const first=rankSources(bars,j,side,model,new Set([bars[j].time]));
    assert.equal(first.length,1);
    assert.equal(first[0].source,bars[j].time);
    assert(Number.isFinite(first[0].score));
  }
});
test('the ranker ignores identifiers, notes, edits to the anchor and subsequent prices',()=>{
  const r=chart('Z154'),copy=structuredClone(r);
  copy.name='not in data';copy.key='unknown';copy.notes='Full candle';
  copy.zone.high+=10;copy.zone.low-=80;
  for(const b of copy.five)if(b[0]>=copy.anchor)b.splice(1,4,500,800,1,50);
  const top=propose(r,model);
  assert.deepEqual(propose(copy,model),top);
  assert(top.choices.every(t=>t.formed<=r.anchor&&Number.isFinite(t.score)));
  assert(top.choices.every((t,i,a)=>!i||a[i-1].score>=t.score));
  assert.equal(top.options[0],top.choices[0]);
});
test('a new defended extreme needs two more M5 closes and cannot rewrite a prior visit',()=>{
  const r=chart('Z154'),{bars,j,side}=view(r),option=review.rows[r.key].choices[0];
  assert.equal(option.method,'Buffered wick');
  const k=bars.findIndex(t=>t.time+300===option.formed);
  assert(k>j+2);
  const correct=t=>matches(t.zone,option.zone);
  assert(!bands(bars.slice(0,k),j,side).some(correct));
  assert(bands(bars.slice(0,k+1),j,side).some(correct));
  const b=bars.slice(0,j+3);
  const z={...option.zone,time:bars[j].time,formed:bars[j].time+900,tests:1,visiting:true};
  const copy=structuredClone(z);
  assert.equal(select(b,[z],z,model),null);
  assert.deepEqual(z,copy);
  assert.equal(select(bars,[z],{...z,tests:0,visiting:false},model),null);
});
test('the custom margin compares materially different zones and treats side and source strictly',()=>{
  const z={low:10,high:11,source:900,side:'short'};
  const rows=[{zone:z,score:1},{zone:{...z,high:10.95},score:.99},{zone:{...z,high:10.35},score:.3}];
  assert.equal(separation(rows),.7);
  assert(matches({...z,low:10.1},z));
  assert(!matches({...z,low:10.11},z));
  assert(!matches({...z,source:600},z));
  assert(!matches({...z,side:'long'},z));
});
test('round 3 offers independent overlays for every proposal and preserves the original training split',()=>{
  const old=read('editor-custom.json'),rows=Object.values(review.rows);
  assert.equal(review.batch,data.digest);
  assert.equal(review.base,old.model);
  assert.equal(rows.length,240);
  assert.equal(rows.filter(t=>t.custom).length,29);
  assert.equal(rows.filter(t=>t.miss).length,14);
  assert.equal(rows.filter(t=>t.scan).length,123);
  assert.equal(rows.filter(t=>t.custom&&t.scan?.matched).length,6);
  assert.equal(rows.filter(t=>t.scan?.matched).length,27);
  assert.equal(rows.filter(t=>t.fold==='all').length,116);
  for(const r of data.rows.filter(r=>r.kind==='proposal')){
    const t=review.rows[r.key];
    assert.equal(t.fold,old.rows[r.key].fold);
    assert(!('notes' in t));
    if(t.scan?.zone){
      const z=t.scan.zone;
      assert(r.five.some(b=>b[0]===z.source));
      assert(t.scan.formed<=r.anchor&&t.scan.formed>=z.source+900);
    }
    assert(t.choices.length>0&&t.choices.length<=3);
    for(const [i,a] of t.choices.entries()){
      assert(a.formed<=r.anchor&&a.formed>=a.zone.source+900);
      assert(r.five.some(b=>b[0]===a.zone.source));
      assert(a.zone.high>a.zone.low);
      assert(!t.choices.slice(0,i).some(b=>b.zone.source===a.zone.source&&overlap(a.zone,b.zone)>=.9));
    }
  }
  const pair=review.rows[chart('Z086').key].choices[0];
  assert.deepEqual([pair.method,pair.zone.low,pair.zone.high],['Two candles',2634.47,2636.20]);
});
test('competition changes only the score at a return and respects the selected fit',()=>{
  const fixture=fake({contest:columns},1);
  const baseModel={id:'base',source:()=>.7,cut:.6,buffer:()=>1,target:()=>2};
  const x=Array(structural.source.length).fill(1);
  assert.equal(features(x).length,columns.length);
  assert.throws(()=>features([1]));
  assert.throws(()=>compete(baseModel,fixture,'missing'));
  const value=compete(baseModel,fixture);
  assert.equal(value.source(x),.7);
  fixture.folds.all.contest[1]=1;
  assert.equal(value.source(x),.7);
  const changed=compete(baseModel,fixture);
  assert.equal(changed.source(x),1.7);
  for(const k of ['target','buffer','cut'])assert.equal(changed[k],baseModel[k]);
});

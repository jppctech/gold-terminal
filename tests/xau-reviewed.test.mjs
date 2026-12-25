import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {at,catalog,feedbackStore,same} from '../research/xau-independent/feedback.mjs';
import {compareFeedback} from '../research/xau-independent/compare-feedback.mjs';
import {compile,matches} from '../research/xau-independent/refinement/engine.mjs';
import {compareOptions,inputs} from '../research/xau-independent/refinement/alternatives.mjs';
import {assess} from '../research/xau-independent/refinement/assess-next.mjs';

const read=file=>JSON.parse(readFileSync(at(file)));
const data=read('editor-data.json'),updates=read('editor-suggestions.json'),weights=read('refinement/weights.json');
const batch=catalog(),model=compile(weights.primary),other=weights.comparisons.folds.all;
const load=r=>updates.rows[r.key];
function isolated(t){
  const folder=mkdtempSync(join(tmpdir(),'tickspire-review-bands-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const path=join(folder,'feedback.jsonl');
  return ()=>feedbackStore(batch,path);
}
test('new feedback scoring skips the first 100, unconfirmed changes and incompatible versions',t=>{
  const store=isolated(t)(), views=data.rows.filter(r=>load(r).priority);
  assert.equal(assess(batch,[],updates).summary.priority.revised,null);
  for(const [i,verdict] of ['accept','pending','reject','unsure','accept'].entries()){
    const r=views[i];
    store.save({key:r.key,zone:load(r).zone,reviewModel:i<4?updates.modelId:undefined,
      trade:'undecided',verdict,notes:'QA',revision:0});
  }
  const {summary}=assess(batch,store.all().records,updates);
  assert.deepEqual(summary.priority,{total:24,pending:20,accepted:1,rejected:1,unsure:1,otherVersion:1,
    original:Number(matches(views[0].zone,load(views[0]).zone)),revised:1,withOptions:1,paired:0});
  assert.equal(summary.other.pending,116);
  assert.equal(summary.journal.pending,78);
});
test('the review overlay keeps all 100 labels separate and prioritizes 24 balanced pending charts',()=>{
  assert.equal(data.digest,updates.batch);
  assert.equal(weights.modelId,updates.modelId);
  assert.deepEqual(weights.comparisons.fields,inputs);
  assert.equal(Object.keys(updates.rows).length,data.rows.length);
  const groups={},counts={held:0,new:0,journal:0},changes={new:0,journal:0};
  for(const [i,r] of data.rows.entries()){
    const m=load(r),ref=batch.rows[i];
    counts[m.phase]++;
    assert.equal('verdict' in m||'trade' in m||'notes' in m,false);
    assert.equal(m.changed,!same(r.zone,m.zone));
    if(m.phase==='held'){
      assert.equal(ref.reviewModel,undefined);
      assert.equal(r.kind,'proposal');
    }else{
      assert.equal(ref.reviewModel,updates.modelId);
      assert.deepEqual(ref.suggested,m.zone);
      if(m.changed)changes[m.phase]++;
    }
    if(m.priority){
      assert.equal(m.phase,'new');
      const k=r.category+' '+r.zone.side;
      groups[k]=(groups[k]??0)+1;
    }
    for(const band of [m.zone,m.custom.zone,m.other]){
      assert.ok(ref.origins.includes(band.source));
      assert.ok(band.low>0&&band.high>band.low);
      assert.equal(band.side,r.zone.side);
    }
  }
  assert.deepEqual(counts,{held:100,new:140,journal:78});
  assert.deepEqual(changes,{new:70,journal:67});
  assert.deepEqual(Object.values(groups),Array(12).fill(2));
});
test('all 218 proposals and alternates reproduce with the retest and future bars removed or corrupted',()=>{
  const predict=r=>compareOptions(r,model,other);
  for(const r of data.rows.filter(r=>load(r).phase!=='held')){
    const shown=load(r);
    const a=predict({...r,five:r.five.filter(b=>b[0]<r.anchor),one:[]});
    const b=predict({...r,zone:{side:r.zone.side,source:r.zone.source},key:'no-identifiers',name:'',one:[],
      five:r.five.map(bar=>bar[0]>=r.anchor?[bar[0],50,10000,1,1]:bar)});
    assert.deepEqual(a,b,r.name);
    assert.ok(a.primary.formed<=r.anchor);
    assert.deepEqual([a.primary.zone,a.custom,a.other],[shown.zone,shown.custom,shown.other],r.name);
  }
});
test('invalid primary models fail before scoring and the overlap test is structural',()=>{
  const invalid=structuredClone(weights.primary);
  invalid.folds.all.origin[0]=NaN;
  assert.throws(()=>compile(invalid),/Invalid origin/);
  assert.throws(()=>compile({...weights.primary,fields:{}}),/Invalid boundary/);
  assert.throws(()=>compile(weights.primary,'unknown'),/Invalid origin/);
  const a={source:1,side:'short',low:11,high:12};
  assert.ok(matches(a,{...a,low:11.1}));
  for(const patch of [{source:2},{side:'long'},{low:11.11}])assert.equal(matches(a,{...a,...patch}),false);
});
test('revision storage distinguishes the proposed band, actual edits, original and chosen candle pair',t=>{
  const open=isolated(t),s=open();
  const row=data.rows.find(r=>load(r).priority&&load(r).changed);
  const m=load(row);
  assert.deepEqual(s.all().records,[]);
  const input={key:row.key,zone:m.zone,verdict:'pending',trade:'undecided',notes:'Two candles',reviewModel:updates.modelId,revision:0};
  assert.throws(()=>s.save({...input,reviewModel:'obsolete'}),{status:400});
  const first=s.save({...input,suggested:row.zone});
  assert.equal(first.changedSuggestion,false);
  assert.deepEqual(first.original,row.zone);
  assert.deepEqual(first.suggested,m.zone);
  const a=row.five.find(b=>b[0]===m.zone.source),b=row.five.find(o=>o[0]<row.anchor&&o[3]!==a[3]&&o[2]!==a[2]);
  let revision=1;
  for(const side of ['long','short'])for(const mode of ['tips','pair']){
    const k=side==='long'?3:2;
    const low=mode==='tips'?Math.min(a[k],b[k]):Math.min(a[3],b[3]);
    const high=mode==='tips'?Math.max(a[k],b[k]):Math.max(a[2],b[2]);
    const edit={...input,revision,pair:{mode,time:b[0]},zone:{...m.zone,side,low,high},verdict:'accept'};
    for(const time of [a[0],row.anchor])assert.throws(()=>s.save({...edit,pair:{time,mode}}),{status:400});
    assert.throws(()=>s.save({...edit,zone:{...edit.zone,high:+(high+1).toFixed(2)}}),{status:400});
    s.save(edit);
    const [v]=open().all().records;
    assert.equal(v.changedSuggestion,!same(edit.zone,m.zone));
    assert.deepEqual(v.pair,edit.pair);
    assert.deepEqual(compareFeedback(row,v).secondCandle,b);
    revision++;
  }
  assert.equal(s.save({...input,revision}).pair,undefined);
  assert.equal(s.all().records.length,1);
});

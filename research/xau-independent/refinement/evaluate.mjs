import {compile,unpack,predict,context,origins,bands,overlap,matches,intentFeatures,intentScore} from './engine.mjs';
import {compareFeedback} from '../compare-feedback.mjs';
import {labels,load,save} from './snapshot.mjs';
import assert from 'node:assert/strict';

const artifact=load('cpu.json');
assert.equal(artifact.digest,load('manifest.json').digest);
const results=labels().map(({r,label})=>{
  const bar=compareFeedback(r,label),side=r.zone.side,truth=label.zone;
  const month=new Date((r.anchor+19800)*1000).toISOString().slice(0,7);
  const tape=r.five.filter(o=>o[0]<=r.anchor).map(unpack);
  const j=tape.findIndex(b=>b.time===r.zone.source);
  const history=tape.slice(0,j+3),ctx=context(history,side);
  const pool=bands(ctx,ctx.j),full=pool[0].zone;
  const wick=pool.find(o=>o.method==='Wick')?.zone;
  const rule=wick&&wick.high-wick.low>.6*Math.abs(tape[j].open-tape[j].close)?wick:full;
  const score=fold=>{
    const model=compile(artifact,fold),v=predict(history,side,model);
    assert(v.formed<=r.anchor);
    const intent=intentScore(model,intentFeatures(truth,tape.at(-1),tape.at(-2),v.unit));
    return {...v,intent};
  };
  return {...bar,month,full,rule,proposal:r.zone,cv:score(month),
    forward:month>='2026-01'?score('forward'):null,
    alternatives:origins(ctx).some(o=>o.source===truth.source)};
});
function summarize(rows,key){
  const n=rows.length,count=fn=>rows.filter(fn).length;
  const check=choose=>({match:count(r=>matches(choose(r),r.zone)),source:count(r=>choose(r).source===r.zone.source),
    meanIoU:+(rows.reduce((a,r)=>a+overlap(choose(r),r.zone),0)/n).toFixed(4)});
  return {n,original:check(r=>r.proposal),full:check(r=>r.full),literal:check(r=>r.rule),
    learned:check(r=>r[key].zone),withAlternate:count(r=>[r[key].zone,r[key].runner,r[key].other].some(z=>matches(z,r.zone))),
    improved:count(r=>!matches(r.proposal,r.zone)&&matches(r[key].zone,r.zone)),
    regressed:count(r=>matches(r.proposal,r.zone)&&!matches(r[key].zone,r.zone)),
    take:count(r=>r.trade==='take'),keptTake:count(r=>r.trade==='take'&&r[key].intent>=.5),
    skip:count(r=>r.trade==='skip'),identifiedSkip:count(r=>r.trade==='skip'&&r[key].intent<.5)};
}
const report={digest:artifact.digest,cv:summarize(results,'cv'),
  forward:summarize(results.filter(r=>r.forward),'forward'),
  byStyle:Object.fromEntries(['Full candle','Wick','Custom'].map(k=>[k,summarize(results.filter(r=>r.selectedShape===k),'cv')])),results};
save('evaluation.json',report);console.log(report.cv,report.forward);
for(const [k,v] of Object.entries(report.byStyle))console.log(k,v.n,v.learned);

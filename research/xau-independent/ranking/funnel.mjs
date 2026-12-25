// Diagnose where hand-reviewed bands fall out of an unseeded scanner.
// This reads the existing frozen inputs after the test and never trains.
import {compileIndependent,makeScanner} from '../../../lib/xau-independent.mjs';
import {read as local,bars} from '../journal.mjs';
import {kept,read,prior,save,fitted} from './io.mjs';
import {propose,compile,view} from './rank.mjs';
import {propose as previous,compile as previousFit} from '../custom/bands.mjs';
import {customScanner} from './scanner.mjs';
import {compete} from './contest.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import assert from 'node:assert/strict';
const labels=kept(),v3=fitted('gpu.json'),v2=prior('gpu.json');
const base=compileIndependent(local('weights.json')),cv=read('evaluation-gpu.json').cv;
const contest=process.argv.includes('--contest')?read('contest.json'):null;
if(contest)assert.equal(contest.digest,read('events.json').digest);
const clean=z=>z?{source:z.time,side:z.side,low:z.low,high:z.high,variant:z.variant,formed:z.formed}:null;
function replay(tape,bot,anchor){
  const state=bot.createBotState();
  const before=[],observations=[];
  let pre;
  for(const b of tape){
    if(b.time===anchor)pre=state.book.pivots.map(clean);
    bot.processMinute(state,b,{inspect:b.time===anchor+240?({five,pool,test,target})=>{
      observations.push({five,pool:pool.map(t=>clean(t.zone)),chosen:clean(test?.zone),intent:test?.strong??false,
        target:target?.price??null});
    }:null});
    if(b.time%300===240&&b.time<anchor){
      const t=b.time+60;
      for(const z of state.book.pivots.slice(-2))if(z.formed===t)before.push(clean(z));
    }
  }
  assert.equal(observations.length,1);
  assert.equal(observations[0].five.time,anchor);
  return {before,pre,...observations[0]};
}
function score(scan,z){
  const same=p=>p?.source===z.source&&p?.side===z.side;
  const created=scan.before.find(same),active=scan.pre.find(same);
  const drawing=matches(active,z),visit=scan.pool.some(same),picked=same(scan.chosen);
  return {created:!!created,active:!!active,drawing,visit,picked,matched:drawing&&picked,
    strong:drawing&&picked&&scan.intent,
    reason:!created?'No pivot':!active?'Removed before return':!drawing?'Wrong width':!visit?'No qualified contact':
      !picked?'Competing pivot':!scan.intent?'Weak rejection':'Geometry and rejection',
    visible:active??null,selected:scan.chosen,eligible:scan.pool.length,
    overlap:active?overlap(active,z):0};
}
const result=[];
for(const {r,v,month,e} of labels){
  const model=compile(v3,month),z=v.zone;
  const {bars:hist,j}=view(r),form=hist[j].time+900;
  assert(form<=r.anchor);
  const early={...r,anchor:form},one=propose(early,model),two=previous(early,previousFit(v2,month));
  const match=o=>matches(o.zone,z);
  const tape=bars('1m',r.anchor-36*3600,r.anchor+240);
  const scanner=replay(tape,customScanner(contest?compete(base,contest,month):base,model),r.anchor);
  const plain=replay(tape,makeScanner(base),r.anchor);
  const test=r.five.find(b=>b[0]===r.anchor);
  assert.deepEqual(['time','open','high','low','close'].map(k=>scanner.five[k]),test.slice(0,5));
  const audited=cv.find(t=>t.id===r.name);
  const forward=month>='2026-01'?score(replay(tape,customScanner(contest?compete(base,contest,'forward'):base,
    compile(v3,'forward')),r.anchor),z):null;
  result.push({id:r.name,shape:e.selectedShape,forward,review:audited.first,atSeed:match(one.choices[0]),
    oldAtSeed:match(two.choices[0]),available:one.choices.some(match),seedTime:form,anchor:r.anchor,
    scanner:score(scanner,z),independent:score(plain,z)});
}
const summarize=a=>{
  const count=(f,keys)=>Object.fromEntries(keys.map(k=>[k,a.filter(r=>f(r)[k]).length]));
  const stages=['created','active','drawing','visit','picked','matched','strong'];
  return {n:a.length,...count(t=>t,['oldAtSeed','atSeed','available','review']),
    independent:count(r=>r.independent,stages),scanner:count(r=>r.scanner,stages),
    reasons:Object.fromEntries(Object.entries(Object.groupBy(a,t=>t.scanner.reason)).map(([k,v])=>[k,v.length]))};
};
const stats={all:summarize(result),custom:summarize(result.filter(t=>t.shape==='Custom')),
  forward:summarize(result.filter(t=>t.forward).map(t=>({...t,scanner:t.forward}))).scanner};
save(contest?'contest-funnel.json':'funnel.json',{stats,rows:result});
console.log(JSON.stringify(stats));

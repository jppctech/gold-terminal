import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {data,load,local,hash,save,labels} from './snapshot.mjs';
import {compareOptions,inputs} from './alternatives.mjs';
import {compile,equal,matches,overlap} from './engine.mjs';

const artifact=load('cpu.json'),other=load('comparisons.json');
const journal=load('journal.json'),stats=load('evaluation.json');
assert.equal(artifact.digest,hash(gunzipSync(readFileSync(local('input.gz')))));
assert.equal(other.digest,hash(gunzipSync(readFileSync(local('comparisons.gz')))));
assert.deepEqual(other.fields,inputs);
const modelId=hash(JSON.stringify([artifact,other])).slice(0,16);
const answers=new Map(labels().map(({r,label})=>[r.key,label]));
const evaluated=new Map(stats.results.map(r=>[r.key,r]));
const rows={};
const checks=[];
function available(r,z){
  return z&&z.high>z.low&&r.five.some(b=>b[0]===z.source&&z.source<r.anchor);
}
for(const r of data.rows){
  const known=answers.get(r.key),e=evaluated.get(r.key);
  const fold=known?e.month:'all';
  const {primary:p,other:base,custom}=compareOptions(r,compile(artifact,fold),other.folds[fold]);
  const model={phase:known?'held':r.kind==='journal'?'journal':'new',zone:p.zone,method:p.method,
    support:+p.support.toFixed(4),changed:!equal(r.zone,p.zone),sizeRatio:p.sizeRatio,
    wickShare:p.wickShare,custom,other:base};
  if(known){
    assert.deepEqual(e.cv.zone,p.zone);
    const hit=z=>matches(z,known.zone);
    checks.push({name:r.name,first:hit(p.zone),second:hit(custom?.zone),third:hit(base),
      base:base?.source===known.zone.source,custom:custom?.zone,other:base});
  }
  if(r.kind==='journal'){
    const result=journal.rows.find(e=>e.id===r.name).after;
    const v=result.selection;
    const candidate=v?{low:v.low,high:v.high,side:v.side,source:Date.parse(v.origin.replace(' ','T')+':00+05:30')/1000}:null;
    model.scanner=available(r,candidate)?candidate:null;
    model.scannerStatus=!candidate?'No active retest':!model.scanner?'Source outside saved window':'Paper replay';
    model.decision=result.decision;
  }
  for(const z of [p.zone,base,custom?.zone])assert(available(r,z),r.key);
  rows[r.key]=model;
}
// Four difficult cases per reaction type, split equally across directions.
// Neither outcomes nor reviewer labels are used to prioritize pending cases.
const fresh=data.rows.filter(r=>rows[r.key].phase==='new');
const score=r=>{
  const p=rows[r.key];
  return (1-p.support)+(1-overlap(p.zone,r.zone))*.45+(1-overlap(p.zone,p.custom.zone))*.25;
};
for(const group of Object.values(Object.groupBy(fresh,r=>r.category+'-'+r.zone.side))){
  for(const r of group.sort((a,b)=>score(b)-score(a)).slice(0,2))rows[r.key].priority=true;
}
const summary={reviewed:answers.size,proposals:fresh.length,updated:fresh.filter(r=>rows[r.key].changed).length,
  priority:fresh.filter(r=>rows[r.key].priority).length,journal:journal.rows.length,
  journalChanged:Object.values(rows).filter(m=>m.phase==='journal'&&m.changed).length,
  first:checks.filter(c=>c.first).length,custom:checks.filter(c=>c.second).length,
  other:checks.filter(c=>c.third).length,otherSource:checks.filter(c=>c.base).length,
  any:checks.filter(c=>c.first||c.second||c.third).length};
save('alternatives.json',{summary,checks});
writeFileSync(new URL('../editor-suggestions.json',import.meta.url),
  JSON.stringify({version:1,batch:data.digest,modelId,summary,rows}).replaceAll('<','\\u003c'));
writeFileSync(new URL('weights.json',import.meta.url),JSON.stringify({
  modelId,primary:{...artifact,folds:{all:artifact.folds.all}},comparisons:{...other,folds:{all:other.folds.all}}}));
console.log(modelId,summary);

import {samples,read,save,data} from './source.mjs';
import {propose,compile,view,shapes} from './bands.mjs';
import {matches,overlap} from '../refinement/engine.mjs';
import assert from 'node:assert/strict';
const file=process.argv.includes('--gpu')?'gpu':'cpu',raw=read(file+'.json');
assert.equal(raw.digest,read('training.json').digest);
const rows=samples().filter(t=>t.v.verdict==='accept');
function check({r,v,m,e,month,dual},fold){
  const model=compile(raw,fold),z=v.zone;
  const {origins,choices,options}=propose(r,model),p=options[0];
  const {bars,side}=view(r);
  assert(choices.every(o=>o.formed<=r.anchor));
  const own=shapes(bars,bars.findIndex(o=>o.time===z.source),side,model);
  const prior=[m.zone,m.custom?.zone,m.other].filter(Boolean);
  return {id:r.name,month,fold,priority:!!m.priority,shape:e.selectedShape,shift:(z.source-r.zone.source)/300,
    before:matches(m.zone,z),beforeThree:prior.some(o=>matches(o,z)),
    source:p.zone.source===z.source,rank:origins.findIndex(o=>o.source===z.source)+1,
    top:matches(p.zone,z),three:options.some(o=>matches(o.zone,z)),
    dual:matches(p.zone,z)||dual&&matches(p.zone,m.zone),
    known:matches(own[0].zone,z),knownMethod:own[0].method,own:own[0].zone,ownSupport:own[0].support,
    possible:choices.some(o=>matches(o.zone,z)),similarity:overlap(p.zone,z),
    max:Math.max(...own.map(o=>overlap(o.zone,z))),
    nearest:own.slice().sort((a,b)=>overlap(b.zone,z)-overlap(a.zone,z))[0],options};
}
function tally(a){
  const keys=['before','beforeThree','source','top','three','dual','known','possible'];
  return {n:a.length,...Object.fromEntries(keys.map(k=>[k,a.filter(o=>o[k]).length]))};
}
const cv=rows.map(o=>check(o,o.month));
const forward=rows.filter(o=>o.month>='2026-01').map(o=>check(o,'forward'));
const original=rows.filter(o=>o.m.priority).map(o=>check(o,'original'));
const stats={cv:tally(cv),old100:tally(cv.filter(o=>!o.priority)),priority:tally(cv.filter(o=>o.priority)),
  full:tally(cv.filter(o=>o.shape.startsWith('Full'))),wick:tally(cv.filter(o=>o.shape.startsWith('Wick'))),
  custom:tally(cv.filter(o=>o.shape==='Custom')),moved:tally(cv.filter(o=>o.shift!==0)),
  forward:tally(forward),original:tally(original)};
console.table(stats);
const artifact={digest:raw.digest,stats,cv,forward,original};
if(file==='gpu'){
  const cpu=read('evaluation-cpu.json');
  const strip=a=>a.map(o=>[o.id,o.options.map(a=>[a.method,a.zone]),o.own]);
  assert.deepEqual(stats,cpu.stats);
  for(const key of ['cv','forward','original'])assert.deepEqual(strip(artifact[key]),strip(cpu[key]));
  const model=compile(raw);
  const next=data.rows.filter(r=>r.kind==='proposal'&&!samples().some(o=>o.r.key===r.key)).map(r=>{
    const options=propose(r,model).options;
    return {id:r.name,key:r.key,options};
  });
  save('remaining.json',next);
}
save('evaluation-'+file+'.json',artifact);

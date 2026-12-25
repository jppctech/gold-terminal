// Optional comparison layer only. Keep the displayed first-round suggestion
// and the feedback identity immutable for any saved or in-progress decision.
import {at,data,read,samples} from './source.mjs';
import {compile,propose} from './bands.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const gpu=read('gpu.json'),audit=read('evaluation-gpu.json'),next=read('remaining.json');
const reviewed=new Map(samples().map(o=>[o.r.key,o]));
const rows={};
for(const r of data.rows.filter(r=>r.kind==='proposal')){
  const t=reviewed.get(r.key);
  const fold=t?.month??'all';
  const options=propose(r,compile(gpu,fold)).options;
  if(t?.v.verdict==='accept')assert.deepEqual(audit.cv.find(o=>o.id===r.name).options,options);
  if(!t)assert.deepEqual(next.find(o=>o.id===r.name).options,options);
  assert(options.length>0&&options.every(o=>o.formed<=r.anchor&&o.zone.source+900<=o.formed));
  rows[r.key]={fold,choices:options.map(({zone,method,formed})=>({zone,method,formed}))};
}
assert.equal(Object.keys(rows).length,240);
writeFileSync(at('editor-custom.json'),JSON.stringify({batch:data.digest,model:gpu.digest,rows}));
console.log('Comparison layer ready',reviewed.size,'month exclusions and',next.length,'new suggestions');

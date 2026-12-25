// Keep all three sets of proposals independent of saved zones and notes.
import {at,data,fitted,read,samples,hash} from './io.mjs';
import {compile,propose} from './rank.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const gpu=fitted('gpu.json'),audit=read('evaluation-gpu.json');
assert.equal(hash(readFileSync(at('private/ranking-3/gpu.json'))),read('parity.json').sha256);
const reviewed=new Map(samples().map(o=>[o.r.key,o]));
const scanned=new Map(read('funnel.json').rows.map(t=>[t.id,t.scanner]));
const rows={};
for(const r of data.rows.filter(r=>r.kind==='proposal')){
  const t=reviewed.get(r.key),fold=t?.month??'all';
  const {options}=propose(r,compile(gpu,fold));
  const check=audit.cv.find(o=>o.id===r.name);
  if(t?.v.verdict==='accept')assert.deepEqual(check.options,options);
  assert(options.length>0&&options.every(o=>o.formed<=r.anchor&&o.zone.source+900<=o.formed));
  const custom=check?.shape==='Custom';
  const observation=scanned.get(r.name);
  // The inspector sees the full scanner book. Two chosen sources predate
  // the chart viewport. Do not plot those at a fabricated origin.
  const selected=observation?.selected;
  const visible=selected&&r.five.some(b=>b[0]===selected.source);
  const scan=observation?{matched:observation.matched,reason:observation.reason,
    available:!!selected,formed:visible?selected.formed:null,zone:visible?{
      low:selected.low,high:selected.high,side:selected.side,source:selected.source}:null}:null;
  rows[r.key]={fold,custom,miss:custom&&!check.first,scan,
    choices:options.map(({zone,method,formed})=>({zone,method,formed}))};
}
assert.equal(Object.keys(rows).length,240);
writeFileSync(at('editor-ranking.json'),JSON.stringify({batch:data.digest,model:gpu.digest,base:gpu.base.digest,rows}));
console.log('Round 3',reviewed.size,'review-month exclusions,',Object.keys(rows).length-reviewed.size,'remaining.');

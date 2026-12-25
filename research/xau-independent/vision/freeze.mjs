import {file,digest,get,save} from './io.mjs';
import {gunzipSync} from 'node:zlib';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {lock} from '../competition/lock.mjs';
import assert from 'node:assert/strict';
const code=['PLAN.md','engine.mjs','prepare.mjs','chart.py','fit.py','validate.py','journal.mjs',
  'evaluate.mjs','local.py','lessons.mjs','io.mjs','trap.mjs','freeze.mjs'];
const checks=Object.fromEntries(code.map(n=>[n,digest(readFileSync(new URL(n,import.meta.url)))]));
const data=Object.fromEntries(['manifest.json','reviews.gz','reference.gz'].map(n=>[n,digest(readFileSync(file(n)))]));
const {meta,parent,sha}=get('manifest.json');
assert.equal(parent,lock());
assert.equal(sha,data['reviews.gz']);
const rows=JSON.parse(gunzipSync(readFileSync(file('reviews.gz'))));
assert.equal(rows.length,meta.length);
const fitting=new Set(meta.filter(m=>m.role==='fit').map(m=>m.key));
assert.equal(fitting.size,93);
assert.equal(meta.filter(m=>m.role==='later').length,30);
for(const [i,[[bars,z],target]] of rows.entries()){
  const {key,role}=meta[i];
  assert.equal(fitting.has(key),role==='fit');
  assert.equal(target>=0,role==='fit');
  assert(bars.length&&bars.length<=108&&z.length>=2&&z.length<=4);
  assert(bars.every(b=>b.length===4&&b.every(Number.isFinite)));
  assert(z.every(v=>v.length===4&&v.every(Number.isFinite)&&v[1]>0));
}
const signature={checks,data,parent};
if(!existsSync(file('freeze.json')))writeFileSync(file('freeze.json'),JSON.stringify(signature),{flag:'wx'});
else assert.deepEqual(get('freeze.json'),signature);
console.log('R7',digest(JSON.stringify(signature)));

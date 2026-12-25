import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { compileIndependent } from '../../lib/xau-independent.mjs';
import { read,write,file,masks,group,cases } from './journal.mjs';
const path=process.argv[2]??file('weights.json');
const bytes=readFileSync(path), m=JSON.parse(bytes), cpu=read('private/cpu.json');
const hash=x=>createHash('sha256').update(x).digest('hex');
assert.match(m.device,/NVIDIA|Tesla/);
assert.equal(m.digest,hash(gunzipSync(readFileSync(file('private/fit.gz')))));
assert.equal(m.digest,cpu.digest);
assert.equal(m.digest,read('manifest.json').digest);
assert.equal(m.folds.length,masks.length);
let error=0;
for(const [i,f] of m.folds.entries()){
  compileIndependent(m,i);
  for(const [key,v] of Object.entries(f)) {
    for(const [j,n] of [v].flat().entries())
      error=Math.max(error,Math.abs(n-[cpu.folds[i][key]].flat()[j]));
  }
}
assert(error<1e-8);
for(const c of cases){
  assert(!masks[group(c)][group(c)]);
  if(c.kind==='chart test') assert(!masks[0][group(c)]);
}
const proof={device:m.device,sha256:hash(bytes),digest:m.digest,folds:m.folds.length,maxCPUError:error};
if(process.argv[2]) {
  writeFileSync(file('weights.json'),bytes);
  write('verification.json',proof);
}
console.log(proof);

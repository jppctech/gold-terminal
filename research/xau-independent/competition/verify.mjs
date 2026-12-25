import {file,get,save,digest} from './io.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {compile as broad} from './rank.mjs';
import {compile as consensus} from './scope.mjs';
import {compile as local} from './local.mjs';
const line=readFileSync(file('export.txt'),'utf8');
const [,sha,payload]=line.match(/COMPETITION_EXPORT\s+([0-9a-f]{64})\.([a-zA-Z0-9+/]+=*)/)||[];
assert(sha&&payload,'Expected complete Colab export');
const bytes=gunzipSync(Buffer.from(payload,'base64'),{maxOutputLength:200000});
assert.equal(digest(bytes),sha);
const gpu=JSON.parse(bytes),cpu=get('cpu.json'),man=get('manifest.json');
assert.equal(gpu.digest,man.digest);
assert.equal(digest(gunzipSync(readFileSync(file('input.gz')))),man.digest);
assert.match(gpu.device,/NVIDIA|Tesla/);
let maxError=0,numeric=0,checked=0,reviews=0;
function check(a,b){
  if(typeof b==='number'){assert(Number.isFinite(a));maxError=Math.max(maxError,Math.abs(a-b));numeric++;return;}
  if(typeof b==='string'){assert.equal(a,b);return;}
  assert.deepEqual(Object.keys(a),Object.keys(b));
  for(const k in b)check(a[k],b[k]);
}
check({...gpu,device:'cpu'},cpu);
assert(maxError<1e-7);
for(const [name,hash] of Object.entries(man.hashes))assert.equal(digest(readFileSync(new URL(name,import.meta.url))),hash);
const {sets,rows}=get('sets.json');
for(const f of man.names){
  const {used}=man.stats[f];
  assert(used.every(i=>f!==rows[i].month&&(f!=='forward'||rows[i].month<'2026-01')));
  for(const build of [broad,consensus,local]){
    const a=build(cpu,man,f),b=build(gpu,man,f);
    for(const {g,h} of rows){
      const {pool,prior}=sets[f][g];
      const u=a.rank(pool,pool[prior],h),v=b.rank(pool,pool[prior],h);
      assert.equal(u.index,v.index);assert.deepEqual(u.order,v.order);
      checked+=pool.length;reviews++;
    }
  }
}
if(existsSync(file('gpu.json')))assert.equal(digest(readFileSync(file('gpu.json'))),sha);
else writeFileSync(file('gpu.json'),bytes,{flag:'wx'});
const receipt={device:gpu.device,sha,maxError,numeric,checked,reviews};
save('parity.json',receipt);console.log(receipt);

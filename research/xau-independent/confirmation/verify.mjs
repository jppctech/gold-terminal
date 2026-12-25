import {file,get,save,digest} from './io.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const line=readFileSync(file('export.txt'),'utf8').trim();
const [,sha,payload]=line.match(/^(?:CONFIRMATION_EXPORT )?([0-9a-f]{64})\.([a-zA-Z0-9+/]+=*)$/)||[];
assert(sha&&payload);
const weights=gunzipSync(Buffer.from(payload,'base64'),{maxOutputLength:100000});
assert.equal(digest(weights),sha);
const gpu=JSON.parse(weights),cpu=get('cpu.json');
assert.equal(gpu.digest,get('manifest.json').digest);
assert.match(gpu.device,/NVIDIA|Tesla/);
let maxError=0,numeric=0;
function verify(a,b){
  if(typeof b==='number'){assert(Number.isFinite(a));maxError=Math.max(maxError,Math.abs(a-b));numeric++;return;}
  if(typeof b==='string'){assert.equal(a,b);return;}
  assert.deepEqual(Object.keys(a),Object.keys(b));
  for(const k in b)verify(a[k],b[k]);
}
verify({...gpu,device:'cpu'},cpu);
assert(maxError<1e-7);
if(existsSync(file('gpu.json')))assert.equal(digest(readFileSync(file('gpu.json'))),sha);
else writeFileSync(file('gpu.json'),weights,{flag:'wx'});
const receipt={device:gpu.device,sha,maxError,numeric};
save('parity.json',receipt);console.log(receipt);

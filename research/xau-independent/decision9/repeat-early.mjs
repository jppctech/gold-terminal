// The frozen first-run importer and scorer share the early.json name.
// Keep the original run recoverable and verify a deterministic replay.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {file,get,digest} from './io.mjs';
import {freeze} from './freeze.mjs';
const f=freeze(),seal=get('early-seal.json');
assert.equal(seal.signature,f.signature);
assert.equal(digest(readFileSync(file('early.bin'))),seal.archive.sha);
const path=file('early.json'),copy=file('early-first-run.json');
if(!existsSync(copy)){
  const original=get('early.json');
  assert.equal(original.signature,f.signature);
  assert.equal(original.key,'early');
  writeFileSync(copy,readFileSync(path),{flag:'wx'});
}
const previous=readFileSync(copy);
assert.equal(JSON.parse(previous).signature,f.signature);
if(existsSync(path)&&!readFileSync(path).equals(previous))assert.deepEqual(get('early.json'),seal.archive);
try{
  writeFileSync(path,JSON.stringify(seal.archive));
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('market.mjs',import.meta.url)),'early'],{stdio:'inherit'});
  assert.equal(run.status,0);
  assert.deepEqual(get('early.json'),JSON.parse(previous));
  console.log('All eight replay ledgers matched the original result.');
}finally{
  writeFileSync(path,previous);
}

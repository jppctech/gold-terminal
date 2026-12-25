import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest,file,get,save} from './io.mjs';
export const modes=['measure','reaction','minute','confidence','combined'];
export function signature(create=false){
  const archive=get('archive.json');
  assert.equal(archive.files.length,24);
  const files={};
  for(const [name,sha] of archive.files){
    if(create)assert.equal(digest(readFileSync(file(name))),sha);
  }
  const prior=JSON.parse(readFileSync(new URL('../private/selection-4/lock.json',import.meta.url)));
  for(const [name,sha] of Object.entries(prior.files)){
    const u=new URL('../'+name,import.meta.url);
    assert.equal(digest(readFileSync(u)),sha,name);
    files[name]=sha;
  }
  const local=['PLAN.md','policy.mjs','model.mjs','base.mjs','features.mjs','run.mjs','lock.mjs','fit.py','io.mjs',
    'collect.mjs','shadow.mjs','pack.mjs','archive.py','dev.py','verify.mjs','notebook.mjs'];
  for(const name of local)files['confirmation/'+name]=digest(readFileSync(new URL(name,import.meta.url)));
  for(const name of ['gpu.json','cpu.json','manifest.json','input.gz','parity.json'])
    files['private/confirmation-5/'+name]=digest(readFileSync(file(name)));
  assert.equal(get('parity.json').sha,files['private/confirmation-5/gpu.json']);
  const state={archive,files,modes,years:[2013,2014],askStress:[0,.1]};
  if(create)save('lock.json',state,'wx');
  else assert.deepEqual(get('lock.json'),state);
  return digest(JSON.stringify(state));
}
if(process.argv[2]==='--lock')console.log(signature(true));

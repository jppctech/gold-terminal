import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {lock,bytes} from '../competition/lock.mjs';
import {get as r6,file as c} from '../competition/io.mjs';
import {get as r7,file as v} from '../vision/io.mjs';
import {get,file,save,digest} from './io.mjs';

export const blocks=[['10-14','10-15','10-16','10-19'],['10-22','10-23','10-26','10-27','10-28'],
  ['10-30'],['11-04','11-05'],['11-12'],['11-16'],['11-18'],['11-25']].map(g=>g.map(x=>'2026-'+x));
export function freeze(make=false){
  const previous=r7('manifest.json'),archive=get('archive.json'),quotes={};
  assert.equal(new Set(blocks.flat()).size,16);
  assert(blocks.flat().every(d=>!previous.daysOut.includes(d)));
  const hashes={};
  const check=(name,path)=>hashes[name]=digest(readFileSync(path));
  for(const n of ['PLAN.md','io.mjs','structure.mjs','rank.mjs','prepare.mjs','develop.mjs',
    'fit.py','verify.py','run_colab.py','bot.mjs','journal.mjs','freeze.mjs','market.mjs','review.mjs','archive.py',
    '../vision/engine.mjs','../vision/portable.mjs','../vision/trap.mjs','../minutes.mjs','../../xau-coach/tape.mjs']){
    check(n,new URL(n,import.meta.url));
  }
  for(const n of ['gpu.json','meta.json','policy.json','training.gz','verified.json','screens.json','archive.json','august.bin'])check(n,file(n));
  for(const n of ['numeric-weights.json','manifest.json','freeze.json','study.json'])check('r7/'+n,v(n));
  for(const n of ['sets.json','review.json','journal.json'])check('r6/'+n,c(n));
  assert.equal(get('verified.json').sha,hashes['gpu.json']);
  assert.equal(get('gpu.json').sha,hashes['training.gz']);
  assert.equal(archive.sha,hashes['august.bin']);
  const known=r6('freeze.json').quotes;
  for(const d of [...blocks.flat(),...previous.daysOut,...Object.keys(known)]){
    quotes[d]=make?digest(bytes(d)):null;
    if(make&&(known[d]||previous.hashes[d]))assert.equal(quotes[d],known[d]||previous.hashes[d]);
  }
  const state={parent:lock(),hashes,quotes,blocks,old:previous.daysOut,regression:Object.keys(known),lag:2000,stress:[0,.10]};
  if(make&&!existsSync(file('freeze.json')))save('freeze.json',state,'wx');
  const saved=get('freeze.json');
  if(!make)state.quotes=saved.quotes;
  assert.deepEqual(saved,state);
  return {...state,signature:digest(JSON.stringify(state))};
}
if(process.argv[1]?.endsWith('structure8\\freeze.mjs')||process.argv[1]?.endsWith('structure8/freeze.mjs'))
  console.log(freeze(process.argv[2]==='--freeze').signature);

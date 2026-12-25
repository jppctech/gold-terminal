import {readFileSync,existsSync} from 'node:fs';
import {get,file,save,digest} from './io.mjs';
import {freeze as parent} from '../structure8/freeze.mjs';
import assert from 'node:assert/strict';
const code=['PLAN.md','archive.py','early.py','io.mjs','choices.mjs','develop.mjs','prepare.mjs','fit.py',
  'run_colab.py','verify.py','failed.mjs','bot.mjs','decide.mjs','ticks.mjs','journal.mjs','review.mjs',
  'freeze.mjs','market.mjs'];
export const modes=['R8','guard','rank','R9'];
export function freeze(make=false){
  const hashes={};
  for(const n of code)hashes[n]=digest(readFileSync(new URL(n,import.meta.url)));
  for(const n of ['training.gz','gpu.json','meta.json','verified.json','policy.json','dev.json'])
    hashes[n]=digest(readFileSync(file(n)));
  assert.equal(hashes['gpu.json'],get('verified.json').sha);
  assert.equal(hashes['training.gz'],get('gpu.json').sha);
  const base=parent();
  const sealed={parent:base.signature,hashes,modes,lag:2000,stress:[0,.10],spread:.2,
    months:['2024-10','2024-11','2024-12'],early:'2009Q4'};
  if(make&&!existsSync(file('freeze.json')))save('freeze.json',sealed,'wx');
  assert.deepEqual(get('freeze.json'),sealed);
  return {...sealed,signature:digest(JSON.stringify(sealed)),base};
}
export function bind(key){
  const f=freeze(),isEarly=key==='early';
  const a=get(isEarly?'early.json':'archive.json');
  if(!isEarly)assert.deepEqual(a.months.map(o=>o.key),f.months);
  const parts=isEarly?[{key:'early',...a}]:a.months;
  for(const v of parts){
    const raw=readFileSync(file(v.key+'.bin'));
    assert.equal(digest(raw),v.sha);assert.equal(raw.length,(isEarly?40:24)*v.n);
  }
  const seal={archive:a,signature:f.signature};
  const name=key+'-seal.json';
  if(!existsSync(file(name)))save(name,seal,'wx');
  assert.deepEqual(get(name),seal);
  return parts;
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/decision9/freeze.mjs'))
  console.log(freeze(process.argv[2]==='--freeze').signature);

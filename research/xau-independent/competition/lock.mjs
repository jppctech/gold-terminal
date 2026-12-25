import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {finalLock} from '../confirmation/final-check.mjs';
import {days} from '../../xau-coach/tape.mjs';
import {file,get,save,digest} from './io.mjs';

const u=n=>new URL(n,import.meta.url);
export const bytes=d=>readFileSync(u('../../xau-retest/cache/quotes/'+d+'.npy'));
export const windows=['2026-05','2026-06','2026-07'];
export const modes=['R4','R5c','R6'];
export function lock(create=false){
  const manifest=get('manifest.json'),proof=get('parity.json'),checks={};
  assert.equal(manifest.parent,finalLock());
  for(const k of ['PLAN.md','DECISION.md','scanner.mjs','review.mjs','bot.mjs','paired.py','market.mjs',
    'lock.mjs','journal.mjs','verify.mjs','portable.py','fallback.mjs','batch.mjs','notebook.mjs','io.mjs','../minutes.mjs','../../xau-coach/tape.mjs',
    '../confirmation/progress.mjs','../private/confirmation-5/progress.json','../private/confirmation-5/journal-scoped.json',
    ...Object.keys(manifest.hashes)]){
    checks[k]=digest(readFileSync(u(k)));
    if(manifest.hashes[k])assert.equal(checks[k],manifest.hashes[k]);
  }
  for(const n of ['manifest.json','gpu.json','cpu.json','input.gz','training.py','portable-training.py','review.json'])checks[n]=digest(readFileSync(file(n)));
  assert.equal(proof.sha,checks['gpu.json']);
  assert.equal(get('gpu.json').digest,manifest.digest);
  const review=get('review.json').stats;
  assert(review.all.r6.match>=review.all.b6.match&&review.moved.r6.match>=review.moved.b6.match&&review.custom.r6.match>=review.custom.b6.match);
  const paired=get('paired.json');
  const dates=days.filter(d=>windows.includes(d.slice(0,7)));
  assert.equal(dates.length,66);
  const quotes=create?Object.fromEntries(dates.map(d=>[d,digest(bytes(d))])):get('freeze.json').quotes;
  assert.deepEqual(Object.keys(quotes),dates);
  for(const [i,[name,sha,n]] of paired.files.entries()){
    assert.equal(name,'paired-'+windows[i]+'.bin');assert(n>20000);
    if(create)assert.equal(digest(readFileSync(file(name))),sha);
  }
  assert.equal(paired.files.length,3);
  const state={parent:manifest.parent,checks,proof,paired,quotes,windows,modes,stress:[0,.1],lag:JSON.parse(readFileSync(u('../freeze.json'))).lag};
  if(create)save('freeze.json',state,'wx');
  else assert.deepEqual(get('freeze.json'),state);
  return digest(JSON.stringify(state));
}
if(process.argv[1]&&/competition[\\/]lock\.mjs$/.test(process.argv[1]))console.log(lock(process.argv[2]==='--freeze'));

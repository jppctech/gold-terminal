import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {hash,at,samples,data,read as prior} from '../custom/source.mjs';
import assert from 'node:assert/strict';
export {hash,at,samples,data,prior};
export const path=n=>at('private/ranking-3/'+n);
mkdirSync(path(''),{recursive:true});
export const read=n=>JSON.parse(readFileSync(path(n)));
export const fitted=n=>({...read(n),base:prior('gpu.json')});
export const save=(n,v,flag='w')=>writeFileSync(path(n),JSON.stringify(v,null,2)+'\n',{flag});
export function kept(){
  const rows=samples().filter(t=>t.v.verdict==='accept');
  assert.equal(rows.length,123);
  assert.equal(hash(readFileSync(at('private/custom-2/reviews.json'))),prior('lock.json').files['custom/../private/custom-2/reviews.json']);
  return rows;
}

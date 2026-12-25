import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {feedbackStore,at,catalog} from '../feedback.mjs';
export const root=at('private/refinement-1/');
export const local=name=>new URL(name,root);
export const hash=x=>createHash('sha256').update(x).digest('hex');
export const load=name=>JSON.parse(readFileSync(local(name)));
export const save=(name,v)=>writeFileSync(local(name),JSON.stringify(v,null,2)+'\n');
export const data=JSON.parse(readFileSync(at('editor-data.json')));
export function snapshot(){
  const batch=catalog();
  assert.equal(data.digest,batch.digest);
  const reviews=feedbackStore(batch).all().records;
  assert.equal(reviews.length,100);
  assert.equal(data.rows.filter(r=>r.kind==='proposal'&&reviews.some(v=>v.key===r.key&&v.verdict==='accept')).length,100);
  mkdirSync(root,{recursive:true});
  const snap={batch:batch.digest,records:reviews};
  writeFileSync(local('labels.json'),JSON.stringify(snap)+'\n',{flag:'wx'});
  console.log('Frozen',reviews.length,'reviews',hash(JSON.stringify(snap)));
}
export function labels(){
  const v=load('labels.json');
  assert.equal(v.batch,data.digest);
  const byKey=new Map(v.records.map(m=>[m.key,m]));
  return data.rows.filter(r=>byKey.has(r.key)).map(r=>({r,label:byKey.get(r.key)}));
}

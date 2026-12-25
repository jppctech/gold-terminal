import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {at,catalog,feedbackStore} from '../feedback.mjs';
import {compareFeedback} from '../compare-feedback.mjs';
import {hash,data} from '../refinement/snapshot.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export {hash,data,at};
export const path=name=>at('private/custom-2/'+name);
export const read=n=>JSON.parse(readFileSync(path(n)));
export const save=(n,v,flag='w')=>writeFileSync(path(n),JSON.stringify(v,null,2)+'\n',{flag});
export const suggestions=JSON.parse(readFileSync(at('editor-suggestions.json')));
export function samples(){
  const snap=read('reviews.json');
  assert.equal(snap.batch,data.digest);
  assert.equal(snap.suggestions,hash(readFileSync(at('editor-suggestions.json'))));
  const map=new Map(snap.records.map(r=>[r.key,r]));
  return data.rows.filter(r=>map.has(r.key)).map(r=>{
    const v=map.get(r.key),m=suggestions.rows[r.key],e=compareFeedback(r,v);
    const month=new Date((r.anchor+19800)*1000).toISOString().slice(0,7);
    // The reviewer explicitly says both ranges are good in this single case.
    const dual=!!(m.priority&&v.notes.includes('both zone is good'));
    return {r,v,m,e,month,dual};
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  mkdirSync(path(''),{recursive:true});
  if(!existsSync(path('reviews.json'))){
    const batch=catalog(),live=feedbackStore(batch).all().records;
    const first=JSON.parse(readFileSync(at('private/refinement-1/labels.json')));
    for(const prev of first.records)assert.deepEqual(live.find(x=>x.key===prev.key),prev);
    const priority=live.filter(r=>suggestions.rows[r.key].priority);
    assert.equal(priority.length,24);
    assert(priority.every(r=>r.verdict!=='pending'&&r.reviewModel===suggestions.modelId));
    const records=[...first.records,...priority];
    save('reviews.json',{batch:batch.digest,records,suggestions:hash(readFileSync(at('editor-suggestions.json')))},'wx');
  }
  const rows=samples();assert.equal(rows.filter(v=>v.dual).length,1);
  console.log(rows.length,'reviewed',rows.filter(o=>o.v.verdict==='accept').length,'kept');
}

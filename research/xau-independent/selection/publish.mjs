import {writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {at,data} from '../ranking/io.mjs';
import {get,file,digest} from './io.mjs';
const {files}=get('lock.json');
for(const key of ['review.json','gpu.json'])assert.equal(digest(readFileSync(file(key))),files['private/selection-4/'+key]);
const rows={};
const charts=new Map(data.rows.map(r=>[r.name,r]));
for(const {id,custom,now,month,anchor} of get('review.json').data){
  const r=charts.get(id);assert.equal(r.anchor,anchor);
  const z=now.selected;
  assert(!z||z.formed<=r.anchor&&z.formed>=z.source+900);
  const visible=z&&r.five.some(b=>b[0]===z.source);
  rows[r.key]={custom,fold:month,reason:now.reason,matched:now.matched,available:!!z,
    zone:visible?{source:z.source,side:z.side,low:z.low,high:z.high}:null,formed:z?.formed,method:z?.variant};
}
assert.equal(Object.keys(rows).length,123);
writeFileSync(at('editor-selection.json'),JSON.stringify({batch:data.digest,model:get('gpu.json').digest,rows}));
console.log('Published',Object.keys(rows).length,'independent scanner comparisons');

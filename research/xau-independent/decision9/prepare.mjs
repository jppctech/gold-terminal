import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {get as r8} from '../structure8/io.mjs';
import {get as r6} from '../competition/io.mjs';
import {same} from '../structure8/rank.mjs';
import {overlap} from '../refinement/engine.mjs';
import {file,save,digest} from './io.mjs';
import {choices} from './choices.mjs';

const {rows}=r6('sets.json'),review=r8('review.json').byMonth.list;
const screens=r8('screens.json'),{folds}=r8('meta.json');
const data={penalties:[.01,.05,.20,.80],source:[],compete:[],width:[],shape:[]};
const trace={source:[],width:[]};
assert.equal(new Set(rows.map(r=>r.id)).size,123);
for(const r of rows){
  const mask=folds.map(f=>+(f==='all'||(f==='forward'?r.month<'2026':
    f.startsWith('dev')?r.month<'2026'&&r.month!==f.slice(3):r.month!==f)));
  const prior=review.find(v=>v.id===r.id).combined.z;
  const key=o=>o.options[0].z;
  const options=choices(screens[r.id],prior,r.h).filter(o=>same(key(o),r.target)||!same(key(o),r.dual));
  const correct=options.find(v=>same(key(v),r.target));
  if(!correct)continue;
  if(options.length>=2){
    const y=options.map(v=>+(correct===v));
    trace.source.push(r.id);
    data.source.push({x:options.map(v=>v.geometry),y,mask});
    data.compete.push({x:options.map(v=>v.against),y,mask});
  }
  const widths=correct.options.filter(o=>overlap(o.z,r.target)>=.9||!r.dual||!same(o.z,r.dual)||overlap(o.z,r.dual)<.9);
  const quality=widths.map(o=>overlap(o.z,r.target));
  if(widths.length<2||Math.max(...quality)<.90)continue;
  // Only label demonstrated widths. Do not promote the least bad miss.
  const mass=quality.map(v=>v>=.9?Math.exp(12*(v-1)):0);
  const total=mass.reduce((a,b)=>a+b,0),y=mass.map(v=>v/total);
  data.width.push({x:widths.map(o=>o.features),mask,y});
  data.shape.push({x:widths.map(o=>o.w),mask,y});
  trace.width.push(r.id);
}
const payload=gzipSync(JSON.stringify(data));
writeFileSync(file('training.gz'),payload);
save('meta.json',{sha:digest(payload),trace,folds});
console.log(digest(payload),payload.length,trace.source.length,trace.width.length);

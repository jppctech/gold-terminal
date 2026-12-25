import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {get as r6} from '../competition/io.mjs';
import {overlap} from '../refinement/engine.mjs';
import {createBook,advance} from './structure.mjs';
import {save,file,digest} from './io.mjs';

const {rows}=r6('sets.json');
const months=[...new Set(rows.map(r=>r.month))].sort();
const folds=['forward','all',...months,...months.filter(m=>m<'2026').map(m=>'dev'+m)];
function allow(fold,r){
  if(fold==='all')return true;
  if(fold==='forward')return r.month<'2026';
  if(fold.startsWith('dev'))return r.month<'2026'&&fold.slice(3)!==r.month;
  return fold!==r.month;
}
assert.equal(rows.length,123);
assert.equal(rows.filter(r=>allow('forward',r)).length,93);
const training={source:[],band:[],penalties:[.005,.025,.10,.40]};
const screens={};
for(const r of rows){
  const book=createBook();
  let hits;
  for(const b of r.h)hits=advance(book,b);
  assert(r.h.at(-1).time===r.a&&hits.every(h=>h.origin.formed<=r.a));
  assert(!screens[r.id]);screens[r.id]=hits;
  const mask=folds.map(f=>+allow(f,r)),same=(h,t)=>h.origin.time===t?.source&&h.origin.side===t.side;
  const list=hits.filter(h=>same(h,r.target)||!same(h,r.dual));
  const pos=list.find(h=>same(h,r.target));
  if(!pos)continue;
  if(list.length>1)training.source.push({mask,x:list.map(h=>h.x),y:list.map(h=>+(h===pos))});
  const z=pos.bands,quality=z.map(b=>overlap(b,r.target)),peak=Math.max(...quality);
  if(z.length<2||peak<.5)continue;
  // Prefer exact geometry. Nearly identical valid widths can share credit.
  const w=quality.map(q=>peak>=.9&&q<.9?0:Math.exp(20*(q-peak)));
  const total=w.reduce((a,b)=>a+b,0);
  training.band.push({mask,x:z.map(b=>b.x),y:w.map(v=>v/total)});
}
const payload=gzipSync(JSON.stringify(training));
writeFileSync(file('training.gz'),payload);
save('screens.json',screens);
const meta={folds,sha:digest(payload),n:rows.length};
save('meta.json',meta);
console.log(meta.sha,payload.length,training.source.length,training.band.length);

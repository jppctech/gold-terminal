import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { at, catalog } from './feedback.mjs';
const read=name=>readFileSync(at(name),'utf8');
const data=read('editor-data.json'), batch=catalog();
const parsed=JSON.parse(data);
if(batch.digest!==parsed.digest||createHash('sha256').update(JSON.stringify(parsed.rows)).digest('hex')!==batch.digest)
  throw Error('Mismatched review dataset and index.');
const logic=read('editor-client.js')+'\n'+read('editor-chart.js');
const suggestions=read('editor-suggestions.json'), overlay=JSON.parse(suggestions);
if(overlay.batch!==batch.digest||batch.rows.some(r=>!overlay.rows[r.key]))throw Error('Mismatched model comparisons.');
const custom=read('editor-custom.json'), layer=JSON.parse(custom);
if(layer.batch!==batch.digest||parsed.rows.some(r=>r.kind==='proposal'&&!layer.rows[r.key]?.choices?.length))
  throw Error('Mismatched comparison layer.');
const ranking=read('editor-ranking.json'), ranked=JSON.parse(ranking);
if(ranked.batch!==batch.digest||ranked.base!==layer.model||parsed.rows.some(r=>
  r.kind==='proposal'&&(!ranked.rows[r.key]?.choices?.length||ranked.rows[r.key].fold!==layer.rows[r.key].fold)))
  throw Error('Mismatched ranking layer.');
const selection=read('editor-selection.json'), scan=JSON.parse(selection);
if(scan.batch!==batch.digest||Object.entries(scan.rows).some(([k,v])=>ranked.rows[k]?.fold!==v.fold))
  throw Error('Mismatched selection layer.');
if(/<\/script/i.test(logic+data+suggestions+custom+ranking+selection))throw Error('Unsafe script content.');
const page=read('editor-template.html')
  .replace('/*STYLE*/',()=>read('editor.css'))
  .replace('/*LOGIC*/',()=>logic)
  .replace('/*SUGGESTIONS*/',()=>suggestions)
  .replace('/*CUSTOM*/',()=>custom)
  .replace('/*RANKING*/',()=>ranking)
  .replace('/*SELECTION*/',()=>selection)
  .replace('/*DATA*/',()=>data);
writeFileSync(at('zone-editor.html'),page);
console.log('Built zone-editor.html for '+batch.rows.length+' cases.');

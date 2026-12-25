import {writeFileSync,readFileSync} from 'node:fs';
import {stamp} from '../../xau-coach/tape.mjs';
import {get as r6} from '../competition/io.mjs';
import {matches} from '../refinement/engine.mjs';
import {get} from './io.mjs';
import {compile,same} from './rank.mjs';
import {freeze} from './freeze.mjs';
import assert from 'node:assert/strict';
const {signature}=freeze(),review=get('review.json'),screens=get('screens.json');
assert.equal(review.signature,signature);
const src=r6('sets.json').rows,rank=compile(),policy=get('policy.json').combined;
const write=(n,t)=>writeFileSync(new URL(n,import.meta.url),t);
const csv=rows=>rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n';
const log=[['test','case','custom','tested IST','side','source IST','low','high','prior match','independent match','R8 side','R8 source IST','R8 low','R8 high','IoU','same origin','strict','R8 independent options','match rank before fallback','stage','source rank without prior','source rank with prior','width rank at correct origin']];
const data=[];
for(const test of ['later','byMonth'])for(const r of review[test].list){
  const {id,target:t,prior:p,independent:i,combined:b,a,custom,month}=r;
  const fold=test==='later'?'forward':month;
  const selection=rank(screens[id],p.z,fold,policy);
  const free=rank(screens[id],null,fold,policy);
  const options=selection.choices;
  const opts=options.flatMap(c=>c.options.map(o=>o.z));
  const originRank=choices=>choices.findIndex(c=>same(c.options[0].z,t))+1;
  const sourceRank=originRank(options),rawRank=originRank(free.choices);
  const edgeRank=sourceRank?options[sourceRank-1].options.findIndex(v=>matches(v.z,t))+1:0;
  const totalSources=options.length;
  const diag=sourceRank?' Your candle ranked '+rawRank+' of '+totalSources+' without the prior and '+sourceRank+' with it.'+
    (edgeRank?' The first qualifying width on that candle ranked '+edgeRank+'.':''):'';
  const without=matches(free.z,t)&&!b.match?' The same weights selected your zone without the prior.':'';
  const alt=opts.find(z=>matches(z,t));
  assert.equal(!!alt,b.available);
  const stage=b.match?'Matched':!b.generated?'Missing origin':!alt?'Zone width':b.source?'Boundary ranking':'Origin ranking';
  const h=src.find(o=>o.id===id).h;
  const start=Math.min(...[t,b.z,p.z,i.z,alt].filter(Boolean).map(z=>h.findIndex(v=>v.time===z.source)));
  assert(start>=0&&h.at(-1).time===a);
  const bars=h.slice(Math.max(0,Math.min(start-10,h.length-56))).map(v=>[v.time,v.open,v.high,v.low,v.close,stamp(v.time).slice(11)]);
  const zone=z=>z&&{low:z.low,high:z.high,index:bars.findIndex(b=>b[0]===z.source),side:z.side,clock:stamp(z.source),variant:z.variant};
  data.push({id,test,diag:diag+without,stage,custom,date:stamp(a),bars,rank:b.pos,total:opts.length,iou:b.iou,
    origin:b.source,manual:zone(t),combined:zone(b.z),independent:zone(i.z),prior:zone(p.z),matching:zone(alt),
    gain:i.match&&!p.match,lost:p.match&&!i.match,changed:b.match!==p.match});
  log.push([test,id,custom,stamp(a),t.side,stamp(t.source),t.low,t.high,p.match,i.match,b.z.side,stamp(b.z.source),b.z.low,b.z.high,b.iou,b.source,b.match,opts.length,b.pos||'',stage,rawRank||'',sourceRank||'',edgeRank||'']);
}
write('zone-attribution.csv',csv(log));
const tape=[['sample','mode','extra ask','side','source IST','low','high','anchor IST','M1 confirmed IST','entry IST','entry','stop','target','planned R','initial risk USD','exit IST','exit','result','realized R','PnL USD','confidence score','reason']];
for(const sample of ['primary','august','october','regression']){
  const v=get(sample+'.json');
  assert.equal(v.signature,signature);
  for(const run of v.runs)for(const t of run.ledger){
    tape.push([sample,run.mode,run.stress,t.side,stamp(t.source),t.low,t.high,stamp(t.anchorTime),
      stamp(t.confirmed),stamp(t.entryTime),t.entry,t.sl,t.tp,t.rr.toFixed(3),t.risk.toFixed(2),t.exitTime&&stamp(t.exitTime),t.exit,t.result,t.r?.toFixed(4),t.pnl,t.score,t.reason]);
  }
}
write('trades.csv',csv(tape));
const journal=[['mode','case','eligible','negative control','right source','right zone','opened','timed match','target match','selected source IST','low','high','objective','reason']];
for(const [k,v] of Object.entries(review.journal))for(const t of v.rows){
  const z=t.selected;
  journal.push([k,t.id,t.eligible,t.negative,t.chosen,t.correct,t.opened,t.matchedEntry,t.matchedTarget,
    z&&stamp(z.time),z?.low,z?.high,t.goal,t.entry?.decision]);
}
write('journal.csv',csv(journal));
const template=readFileSync(new URL('../vision/gallery.template.html',import.meta.url),'utf8');
const plot=template.slice(template.indexOf('function plot('),template.indexOf('let list=[]'))
  .replace('viewBox="0 0 ', 'style="min-width:'+ "'+Math.max(880,n*11)+'" +'px" viewBox="0 0 ')
  .replace('dx*.67','dx*.71').replace('BOT BASE','SELECTED');
const gallery=readFileSync(new URL('viewer.html.in',import.meta.url),'utf8')
 .replace('/*STYLE*/',()=>template.split('<style>')[1].split('</style>')[0])
 .replace('/*PLOT*/',()=>plot)
 .replace('/*DATA*/[]',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
write('review.html',gallery);
console.log(data.length+' charts, '+(tape.length-1)+' replay rows');

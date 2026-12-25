import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {stamp} from '../../xau-coach/tape.mjs';
import {get as r6} from '../competition/io.mjs';
import {file,get} from './io.mjs';
import {freeze} from './freeze.mjs';
import {diagnoses} from './diagnose.mjs';
const {signature}=freeze();
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const write=(n,s)=>writeFileSync(new URL(n,import.meta.url),s);
const csv=a=>a.map(row=>row.map(s=>'"'+String(s??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n';
const v=get('review.json'),h=r6('sets.json').rows;
assert.equal(signature,v.signature);
const chart=[],log=[['sample','id','custom','tested IST','side','manual source IST','low','high','R8 source IST','R8 low','R8 high','R8 price IoU','R8 match','R9 source IST','R9 low','R9 high','R9 price IoU','R9 match','action','change','source margin','width margin']];
for(const key of ['later','byMonth'])for(const r of v[key].list){
  const {id,a,custom,target:t,r8,r9,why,match,gain,lift}=r;
  const hist=h.find(o=>o.id===id).h;
  assert.equal(hist.at(-1).time,a);
  const first=Math.min(...[t,r8.z,r9.z].map(z=>hist.findIndex(o=>o.time===z.source)));
  assert(first>=0);
  const bars=hist.slice(Math.max(0,Math.min(first-10,hist.length-56))).map(o=>[o.time,o.open,o.high,o.low,o.close,stamp(o.time).slice(11)]);
  const zone=(z,q)=>({index:bars.findIndex(b=>b[0]===z.source),clock:stamp(z.source),low:z.low,high:z.high,side:z.side,
    variant:z.variant,ok:q?.match,origin:q?.source,iou:q?.iou});
  const change=why==='Candle'||why==='Width';
  chart.push({id,key,audit:diagnoses.get(key+'-'+id),custom,bars,match,change,why,date:stamp(a),manual:zone(t),r8:zone(r8.z,r8),r9:zone(r9.z,r9),available:r8.available});
  const record=q=>[stamp(q.z.source),q.z.low,q.z.high,q.iou,q.match];
  log.push([key,id,custom,stamp(a),t.side,stamp(t.source),t.low,t.high,...record(r8),...record(r9),why,match,gain,lift]);
}
chart.sort((a,b)=>Number(b.match==='gained')-Number(a.match==='gained')||Number(b.match==='lost')-Number(a.match==='lost')||a.id.localeCompare(b.id));
write('zone-attribution.csv',csv(log));
const original=read('../vision/gallery.template.html');
const styles=original.split('<style>')[1].split('</style>')[0];
const plot=original.slice(original.indexOf('function plot('),original.indexOf('let list=[]'))
  .replace('viewBox="0 0 ', 'style="min-width:'+ "'+Math.max(880,n*11)+'" +'px" viewBox="0 0 ')
  .replace('const n=r.bars.length,W=1260,H=482,top=36,bot=449,dx=1160/n','const n=r.bars.length,W=Math.max(1260,100+n*11),H=482,top=36,bot=449,dx=(W-100)/n')
  .replaceAll('1180','W-80').replaceAll('1248','W-12').replaceAll('1128','W-132')
  .replace('dx*.67','dx*.71').replace("'BOT BASE'","view.toUpperCase()+' BASE'");
write('review.html',read('viewer.html.in').replace('/*STYLE*/',()=>styles).replace('/*PLOT*/',()=>plot)
  .replace('/*DATA*/[]',()=>JSON.stringify(chart).replaceAll('<','\\u003c')));
const journal=[['model','case','eligible','negative','origin','zone','timed entry','matched target','opened','side','source IST','low','high','target','decision']];
for(const [mode,j] of Object.entries(v.journal))for(const r of j.rows){
  const z=r.selected;
  journal.push([mode,r.id,r.eligible,r.negative,r.chosen,r.correct,r.matchedEntry,r.matchedTarget,r.opened,
    z?.side,z&&stamp(z.time),z?.low,z?.high,r.goal,r.entry?.decision]);
}
write('journal.csv',csv(journal));
const ledger=[['feed','policy','additional ask','block','side','source IST','low','high','M5 IST','confirmation IST','entry IST','entry','stop','target','planned R','risk USD','score','exit IST','exit','result','realized R','USD','reason']];
const actions=[['feed','policy','additional ask','M5 IST','side','action','old source IST','new source IST','failed source IST','stop time IST','reason']];
const metrics=[['feed','policy','additional ask','closed','wins','unknown','R','USD','drawdown R','same source repeats','blocked M5','candle overrides','width overrides']];
for(const k of ['primary','regression','early','ticks']){
  if(!existsSync(file(k+'.json'))&&process.argv.includes('--preview'))continue;
  const feed=get(k+'.json');assert.equal(feed.signature,signature);
  for(const run of feed.runs){
    const {mode,stress,parts,decisions,metrics:m,actions:b,repeat}=run;
    metrics.push([k,mode,stress,m.n,m.wins,m.unknown,m.netR,m.usd,m.drawdownR,repeat,b.Blocked,b.Candle,b.Width]);
    for(const part of parts)for(const t of part.ledger)ledger.push([k,mode,stress,part.id,t.side,stamp(t.source),t.low,t.high,
      stamp(t.anchorTime),stamp(t.confirmed),stamp(t.entryTime),t.entry,t.sl,t.tp,t.rr,t.risk,t.score,t.exitTime&&stamp(t.exitTime),t.exit,t.result,t.r,t.pnl,t.reason]);
    for(const d of decisions)actions.push([k,mode,stress,stamp(d.at),d.side,d.action,d.from&&stamp(d.from),
      (d.to||d.source)&&stamp(d.to||d.source),d.failed&&stamp(d.failed),d.exit&&stamp(d.exit),d.reason]);
  }
}
write('trades.csv',csv(ledger));write('decisions.csv',csv(actions));write('metrics.csv',csv(metrics));
console.log(chart.length,'charts',ledger.length-1,'ledger records',metrics.length-1,'comparisons');

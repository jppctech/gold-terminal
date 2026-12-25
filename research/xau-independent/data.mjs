import { fields,updateBook,sourceFeatures,padding,response,destinationRows,intentFeatures } from '../../lib/xau-structure.mjs';
import { overlap,eventAt } from '../../lib/xau-policy.mjs';
import { signFor } from '../../lib/xau-zones.mjs';
import { cases,group,masks,file,write,bars } from './journal.mjs';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const rows=Object.fromEntries(Object.keys(fields).map(k=>[k,[]]));
const counts={};
const seen=new Set();
function example(head,g,w,y,x){
  assert.equal(x.length,fields[head].length,head);
  assert([w,y,...x].every(Number.isFinite),head);
  rows[head].push([g,w,y,...x].map(n=>+n.toFixed(6)));
}
function pairs(head,g,pool,utility,margin,w=1) {
  if(!pool.length) return;
  const best=pool.reduce((a,b)=>utility(a)>utility(b)?a:b);
  const others=pool.filter(o=>utility(best)-utility(o)>margin);
  if(!others.length) return;
  for(const o of others) example(head,g,w/others.length,1,best.x.map((v,i)=>v-o.x[i]));
  counts[head]=(counts[head]??0)+1;
}
const audit=[];
for(const e of cases) {
  const g=group(e), t=e.source.time,a=e.testBar.time, s=signFor(e.side);
  if(!masks[0][g] || e.kind==='chart test') continue;
  if(!e.primary && e.zoneLabel==null && e.kind!=='audit') continue;
  const book={hist:[],pivots:[]},broad={hist:[],pivots:[]};
  let source,tests;
  for(const bar of bars('5m',a-36*3600,a)){
    const r=updateBook(book,bar);
    const wide=updateBook(broad,bar,{width:x=>x[fields.width.indexOf('full')]});
    source??=r.formed.find(z=>z.side===e.side&&z.time===t);
    tests=r.tests.some(o=>o.zone.side===e.side&&o.zone.time===t)?r.tests:wide.tests;
  }
  assert.equal(book.hist.at(-1).time,a);
  const positive=e.zoneLabel===1 || ['audit-4','audit-5'].includes(e.id);
  const record={id:e.id,group:g,formed:!!source,tests:tests.length};
  audit.push(record);
  if(!source||source.formed>a) continue;
  if(e.primary&&(e.kind==='drawing' || e.kind==='inferred'&&positive)) {
    // Reconstructed wick labels carry less weight than hand-painted bands.
    const weight=e.kind==='drawing'?1:.2;
    const endpoints=source.options.filter(o=>['wick','full'].includes(o.variant));
    pairs('width',g,endpoints,o=>overlap(o,e),.04,.7*weight);
    pairs('width',g,source.options,o=>overlap(o,e),.04,.3*weight);
    record.bestIoU=Math.max(...source.options.map(o=>overlap(o,e)));
  }
  const correct=tests.find(o=>o.zone.id===source.id);
  record.ranked=!!correct;
  if((positive || e.id==='audit-2')&&correct)
    pairs('source',g,tests.map(o=>({id:o.zone.id,x:sourceFeatures(o,book.hist)})),o=>Number(o.id===source.id),.5);
  // Labels use the annotated origin even if the initial wick policy missed it.
  // Inference and held-out scoring always have to retrieve it from the live book.
  const b=book.hist.at(-1),p=s===1?b.low:b.high;
  const z={...source,low:e.low,high:e.high};
  const event=eventAt(z,b);
  const test={zone:z,bar:b,extreme:p,swept:event==='sweep',reversal:!!correct?.reversal,
    reclaimed:s*b.close>=(s===1?z.high:-z.low)};
  if(event!=='miss'&&(positive||e.zoneLabel===0)&&!seen.has(z.id+'-'+a)){
    example('intent',g,1,Number(positive),intentFeatures(response(test,book.hist)));
    seen.add(z.id+'-'+a);
  }
  if(positive && e.stopSource==='drawing'&&e.sl!=null) {
    const clear=Math.min(s*p,s===1?z.low:-z.high)-s*e.sl;
    const q=e.taught?.quote;
    if(clear>0) example('buffer',g,1,Math.log1p(clear),padding(test,q?q.ask-q.bid:.2));
  }
  const objective=e.id==='audit-2'?4171.90:e.objective;
  if((positive||e.id==='audit-2')&&objective!=null){
    const targets=destinationRows(book.hist,z);
    const fit=o=>-Math.abs(o.price-objective)/z.range;
    record.error=targets.length?-Math.max(...targets.map(fit)):null;
    if(record.error!=null&&record.error<=.65) pairs('target',g,targets,fit,.55,e.id==='audit-2'?2:1);
  }
}
write('fit-coverage.json',audit);
console.log('Training comparisons',counts,'intent',rows.intent.length,'negatives',rows.intent.filter(r=>!r[2]).length,'clearances',rows.buffer.length);
const development=bars('5m',Date.parse('2025-01-01T00:00Z')/1000,Date.parse('2026-04-30T23:59Z')/1000);
const dev={hist:[],pivots:[]};
for(let i=0;i<development.length-12;i++) {
  const b=development[i],{tests}=updateBook(dev,b);
  if(!tests.length || i%3 || development[i+12].time-b.time!==3600) continue;
  const test=tests[i%tests.length];
  const s=signFor(test.zone.side), width=1.5*test.zone.range;
  // Later candles can label an already-frozen event only. Discard ties.
  const x=response(test,dev.hist);
  for(let k=i+1;k<=i+12;k++) {
    const next=development[k],up=next.high>=b.close+width,down=next.low<=b.close-width;
    if(!up&&!down) continue;
    if(up!==down) example('direction',0,1,Number(up===(s===1)),x);
    break;
  }
}
const raw=Buffer.from(JSON.stringify({schema:2,fields,rows,masks}));
const digest=createHash('sha256').update(raw).digest('hex');
writeFileSync(file('private/fit.gz'),gzipSync(raw,{level:9}));
const manifest={digest,folds:masks.length,counts:Object.fromEntries(Object.entries(rows).map(([k,r])=>[k,r.length]))};
write('manifest.json',manifest);
console.log(manifest);

import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {file,cases,read,bars} from './journal.mjs';
import {epoch,stamp} from '../xau-coach/tape.mjs';
import {markets,sessionWindow} from '../../lib/trading-sessions.mjs';
import {propose,choose} from './proposals.mjs';
import {eventAt} from '../../lib/xau-policy.mjs';

const previous=read('review.json');
const candidates=propose(bars('5m',epoch('2025-01-01 00:00'),epoch('2026-04-30 23:59')));
const selected=choose(candidates);
const pack=b=>[b.time,b.open,b.high,b.low,b.close];
function enrich(r) {
  const a=r.anchor;
  const start=Math.min(a-120*300,r.zone.source-24*300,(r.alternative?.source??a)-24*300);
  const five=bars('5m',start,a+18*300),one=bars('1m',a-36*60,a+300+90*60);
  const test=five.find(b=>b.time===a);
  assert(test&&five.some(b=>b.time===r.zone.source)&&r.zone.source<a&&r.zone.high>r.zone.low,r.key);
  if(r.alternative)assert(five.some(b=>b.time===r.alternative.source));
  const ranges=[];
  for(let d=Math.floor(start/86400)*86400-86400;d<=a+6000;d+=86400) {
    if([0,6].includes(new Date(d*1000).getUTCDay()))continue;
    for(const market of markets.filter(m=>['tokyo','london','ny'].includes(m.id))) {
      const w=sessionWindow(d,market.zone,market);
      if(w.end>=start&&w.start<=a+6000)ranges.push({...w,name:market.name});
    }
  }
  const event=eventAt(r.zone,test);
  if(r.kind==='proposal'){
    assert(r.category!=='Near miss'||event==='miss');
    assert(r.category!=='Sweep'||event==='sweep');
    assert(r.intervening>r.zone.source && r.intervening<a && r.defended.every(t=>t<a));
  }
  return {...r,event,session:ranges.filter(w=>w.start<=a&&w.end>a).map(w=>w.name).join(' + ')||'Between sessions',
    ranges,five:five.map(pack),one:one.map(pack)};
}
const fresh=selected.map((e,i)=>{
  const {rank,...rest}=e;
  return enrich({...rest,kind:'proposal',key:'mt5-'+e.zone.source+'-'+e.anchor+'-'+e.zone.side,
    name:'Z'+String(i+1).padStart(3,'0')});
});
const prior=previous.rows.map((r,i)=>{
  const e=cases[i],v=r.held;
  assert.equal(e.id,r.id);
  const from=v=>v?{source:epoch(v.origin),side:v.side,low:v.low,high:v.high}:null;
  return enrich({key:'journal-'+e.id,name:e.id,zone:from(r.expected),alternative:from(v.selection),
    anchor:e.testBar.time,method:e.kind,category:e.event,kind:'journal',eligible:r.eligible,
    lesson:e.lesson,levels:r.expected,held:v,unfiltered:r.unfiltered,label:r.label,primary:r.primary});
});
const rows=[...fresh,...prior];
assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);
assert.equal(new Set(fresh.map(r=>stamp(r.anchor).slice(0,10))).size,240);
const index=rows.map(({key,name,zone,anchor,five,kind,category,method,alternative})=>({
  key,name,zone,anchor,kind,category,method,alternative,origins:five.filter(b=>b[0]<anchor).map(b=>b[0])
}));
const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
const batch={version:1,digest,symbol:'XAUUSD',timezone:'Asia/Kolkata'};
const out=JSON.stringify({...batch,rows}).replaceAll('<','\\u003c');
writeFileSync(file('editor-index.json'),JSON.stringify({...batch,rows:index}));
writeFileSync(file('editor-data.json'),out);
const counts=f=>Object.fromEntries(Object.entries(Object.groupBy(fresh,f)).map(([k,a])=>[k,a.length]));
console.log({digest,candidates:candidates.length,selected:fresh.length,prior:prior.length,
  sides:counts(r=>r.zone.side),forms:counts(r=>r.method),events:counts(r=>r.category),
  alternatives:fresh.filter(r=>r.alternative).length,bytes:out.length});

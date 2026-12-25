import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {at,catalog,feedbackStore} from '../research/xau-independent/feedback.mjs';
import {compareFeedback} from '../research/xau-independent/compare-feedback.mjs';
import {editorServer} from '../research/xau-independent/editor-server.mjs';
import {propose,categories} from '../research/xau-independent/proposals.mjs';

const read=name=>readFileSync(at(name),'utf8');
const batch=catalog(),data=JSON.parse(read('editor-data.json'));
const fresh=data.rows.filter(r=>r.kind==='proposal');
const first=fresh[0];
function location(t) {
  const folder=mkdtempSync(join(tmpdir(),'tickspire-zone-editor-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  return join(folder,'feedback.jsonl');
}
function sample(c=first){
  return {key:c.key,revision:0,zone:{...c.zone},notes:'Test\nfull base <note>',trade:'skip',verdict:'accept'};
}
test('review set has distinct days and balanced proposals, with original journal views intact',()=>{
  assert.equal(batch.digest,createHash('sha256').update(JSON.stringify(data.rows)).digest('hex'));
  assert.equal(data.digest,batch.digest);
  assert.equal(new Set(data.rows.map(r=>r.key)).size,318);
  assert.equal(data.rows.length,batch.rows.length);
  assert.equal(fresh.length,240);
  assert.equal(new Set(fresh.map(r=>Math.floor((r.anchor+19800)/86400))).size,240);
  assert.equal(fresh.filter(r=>r.alternative).length,121);
  for(const category of categories)for(const side of ['long','short']){
    assert.equal(fresh.filter(r=>r.category===category&&r.zone.side===side).length,20);
  }
  const ref=JSON.parse(read('review.json')).rows;
  const prior=data.rows.filter(r=>r.kind==='journal');
  assert.equal(prior.length,78);
  assert.deepEqual(prior.map(r=>r.levels),ref.map(r=>r.expected));
  for(const [i,r] of data.rows.entries()){
    const idx=batch.rows[i];
    assert.equal(idx.key,r.key);
    assert.deepEqual(idx.zone,r.zone);
    assert.deepEqual(idx.origins,r.five.filter(b=>b[0]<r.anchor).map(b=>b[0]));
    assert.ok(idx.origins.includes(r.zone.source));
    if(r.alternative)assert.ok(idx.origins.includes(r.alternative.source));
    assert.ok(r.five.some(b=>b[0]===r.anchor));
    assert.deepEqual(r.one.filter(a=>a[0]>=r.anchor&&a[0]<r.anchor+300).map(a=>a[0]),
      [0,60,120,180,240].map(t=>r.anchor+t));
    for(const series of [r.five,r.one]) {
      assert.ok(series.every(([t,o,h,l,c],i)=>h>=Math.max(o,c)&&l<=Math.min(o,c)&&(!i||t>series[i-1][0])));
    }
  }
});
test('proposals can be formed from the past and test candle alone',()=>{
  let checked=0;
  for(const row of fresh){
    assert.ok(row.intervening>row.zone.source&&row.intervening<row.anchor);
    assert.ok(row.defended.every(t=>t<row.anchor));
    assert.equal(row.category==='Near miss',row.event==='miss');
    const src=row.five.findIndex(b=>b[0]===row.zone.source);
    // The five opening windows with fewer than 18 earlier bars use the previous
    // week to normalize candle range. Their stored panel begins after the gap.
    if(src<18)continue;
    const past=row.five.filter(a=>a[0]<=row.anchor).map(([time,open,high,low,close])=>({time,open,high,low,close}));
    const result=propose(past).find(v=>v.anchor===row.anchor&&v.zone.side===row.zone.side&&v.zone.source===row.zone.source);
    assert.deepEqual(result?.zone,row.zone,row.name);
    assert.equal(result.category,row.category);checked++;
  }
  assert.equal(checked,235);
});
test('drafts, decisions, notes and exact corrections survive reload without changing originals',t=>{
  const path=location(t),store=feedbackStore(batch,path);
  const draft=sample();draft.zone.high+=1;draft.zone.high=+draft.zone.high.toFixed(2);
  draft.verdict='pending';
  const saved=store.save(draft);
  assert.equal(saved.changed,true);assert.deepEqual(saved.original,first.zone);
  assert.throws(()=>store.save(draft),{status:409});
  store.save({...saved,verdict:'accept',trade:'skip'});
  const [row]=feedbackStore(batch,path).all().records;
  assert.equal(row.revision,2);assert.equal(row.verdict,'accept');assert.equal(row.trade,'skip');
  assert.equal(row.notes,draft.notes);
  assert.equal(readFileSync(path,'utf8').trim().split('\n').length,2);
  assert.throws(()=>feedbackStore({...batch,digest:'changed'},path),/different batch/);
});
test('invalid intervals, sources, keys, verdicts and notes are refused',t=>{
  const store=feedbackStore(batch,location(t)),s=sample();
  for(const patch of [{key:'unknown'},{zone:{...s.zone,source:first.anchor}},
    {zone:{...s.zone,low:s.zone.high}},{zone:{...s.zone,high:Infinity}},
    {zone:{...s.zone,high:4321.333}},{zone:{...s.zone,side:'invalid'}},
    {notes:'x'.repeat(4001)},{notes:[]},{trade:'invalid'},{verdict:'invalid'},{revision:-1}]){
    assert.throws(()=>store.save({...s,...patch}),{status:400});
  }
  assert.equal(store.all().records.length,0);
});
test('the match test requires the same source and side plus 90% price intersection over union',()=>{
  const c={...first,zone:{side:'long',source:1,low:10,high:11},five:[[1,11,12,10,12],[2,11,11,10,10]]};
  const v=sample(c);
  const score=patch=>compareFeedback(c,{...v,zone:{...v.zone,...patch}});
  assert.equal(score({high:10.9}).matches90,true);
  assert.equal(score({high:10.89}).matches90,false);
  assert.equal(score({source:2}).matches90,false);
  assert.equal(score({side:'short'}).matches90,false);
  assert.equal(score({high:12}).selectedShape,'Full candle');
  assert.equal(score({}).selectedShape,'Wick');
  assert.equal(score({}).wickToBodyPct,100);
  assert.equal(score({side:'short'}).wickToBodyPct,0);
  const flat={...c,five:[[1,11,12,10,11]]};
  assert.equal(compareFeedback(flat,v).wickToBodyPct,null);
});
test('the portable HTML includes the same tape, scripts and styles, with no remote dependency',()=>{
  const html=read('zone-editor.html');
  assert.equal(html,read('editor-template.html')
    .replace('/*STYLE*/',()=>read('editor.css'))
    .replace('/*LOGIC*/',()=>read('editor-client.js')+'\n'+read('editor-chart.js'))
    .replace('/*SUGGESTIONS*/',()=>read('editor-suggestions.json'))
    .replace('/*CUSTOM*/',()=>read('editor-custom.json'))
    .replace('/*RANKING*/',()=>read('editor-ranking.json'))
    .replace('/*SELECTION*/',()=>read('editor-selection.json'))
    .replace('/*DATA*/',()=>read('editor-data.json')));
  assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+href=/i);
  const js=read('editor-client.js')+'\n'+read('editor-chart.js');
  assert.doesNotThrow(()=>new Function(js));
  const ids=new Set([...read('editor-template.html').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.has(id),id);
});
test('loopback editor checks origin, dataset and revision and persists notes outside the HTML',async t=>{
  const path=location(t),server=editorServer(batch,feedbackStore(batch,path));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const url='http://127.0.0.1:'+server.address().port;
  const post=(patch={},body=JSON.stringify(sample()))=>fetch(url+'/reviews',{method:'POST',body,
    headers:{'Content-Type':'application/json',Origin:url,'X-Zone-Batch':batch.digest,...patch}});
  assert.equal((await (await fetch(url+'/health')).json()).batch,batch.digest);
  assert.equal((await fetch(url+'/private/zone-feedback.jsonl')).status,404);
  assert.equal((await post({Origin:'https://unrelated.invalid'})).status,403);
  assert.equal((await post({'X-Zone-Batch':'other'})).status,403);
  assert.equal((await post({},'not valid')).status,400);
  assert.equal((await post({},'x'.repeat(33000))).status,413);
  assert.equal((await post()).status,200);
  assert.equal((await post()).status,409);
  const state=await (await fetch(url+'/reviews')).json();
  assert.equal(state.records[0].notes,sample().notes);
  assert.deepEqual(state,feedbackStore(batch,path).all());
  const page=await (await fetch(url+'/')).text();
  assert.ok(page===read('zone-editor.html'));
});

// Compare policies on the same quote sets. This table is retrospective.
// None of these reruns changes the signatures or the held-out reports.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {file,get,save} from './io.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {finalLock} from './final-check.mjs';
const archived=n=>JSON.parse(readFileSync(new URL('../'+n+'.json',file(''))));
const results=get('results.json');
assert.equal(results.hashes[2],finalLock());
const labels=['R4 · Source and target','R5a · Three vetoes','R5b · TP advisory','R5c · Setup-specific check'];
const modes=['measure','combined','revised','scoped'];
const ids=rows=>rows.filter(t=>t.eligible).map(t=>t.id);
const current=get('journal.json');
const baseIds=ids(current.rows);
assert.equal(baseIds.length,14);
function journal(name){
  const report=archived(name);
  assert.deepEqual(ids(report.rows),baseIds);
  return report.stats.eligible;
}
const first=journal('refinement-1/journal'),selective=journal('refinement-1/selective-journal');
const third=journal('ranking-3/journal'),fourth=journal('selection-4/journal');
const count=21660325;
function tape(name){
  const r=archived(name).runs.find(v=>v.protocol==='ticks');
  assert.equal(r.stats.ticks,count);
  return r;
}
const firstFit=tape('refinement-1/regression');
const other=archived('ranking-3/contest-check').stats;
const source=archived('selection-4/ticks-sources');
assert.equal(source.tickStats.ticks,count);
const tapeCases=[
 ['Paper reference',firstFit.current,null],
 ['R0 · Original independent',firstFit.baseline,first.before.matchedEntry],
 ['R1 · First review',firstFit.after,first.after.matchedEntry],
 ['R1 · Selective',tape('refinement-1/selective-regression').after,selective.after.matchedEntry],
 ['R2 · Broad',tape('custom-2/regression').after,third.custom.matchedEntry],
 ['R2 · Custom only',tape('custom-2/specialist-regression').after,third.specialist.matchedEntry],
 ['R3 · Custom ranking',tape('ranking-3/regression').after,third.ranking.matchedEntry],
 ['R3 · Broad ranking',tape('ranking-3/broad-regression').after,third.broad.matchedEntry],
 ['R3 · Competing sources',other.ticks,other.eligible.after.matchedEntry],
 ['R4 · Sources only',source.stats.ticks,fourth.sources.matchedEntry],
 ...modes.map((m,i)=>{
   const ticks=get('ticks-'+m+'.json');
   assert.equal(ticks.stats.ticks,count);
   return [labels[i],ticks.metrics,results.journals.find(t=>t.name===m).match];
 })
];
const change=(a,b)=>+(a-b).toFixed(2);
const ticks=tapeCases.map(([label,r,matches],i)=>({label,...r,matches,
  delta:i?change(r.netR,tapeCases[i-1][1].netR):null,
  journalDelta:i>1?matches-tapeCases[i-1][2]:null}));
const years=[2010,2011,2012,2013,2014];
function read(mode,year,stress){
  const rerun=mode==='combined'&&year<=2012||mode==='revised'&&year>2012||mode==='scoped'&&year>2010;
  const path=mode+'-'+year+'.json';
  const record=get((rerun?'backfill-':'run-')+path);
  if(rerun)assert.equal(record.lock,results.hashes[2]);
  else assert.equal(record.signature,results.hashes[year===2010?2:year<=2012?1:0]);
  const run=record.runs.find(r=>r.stress===stress);
  assert.equal(run.mode,mode);assert.equal(run.year,year);
  assert.deepEqual(summary(run.ledger),run.metrics);
  if(mode==='scoped'&&[2011,2012].includes(year)&&!stress){
    const previous=get('run-'+path).runs[0];
    const signature=r=>r.ledger.map(t=>[t.entryTime,t.side,t.sl,t.tp,t.r]);
    assert.deepEqual(signature(previous),signature(run));
  }
  return run.ledger;
}
const five=[];
for(const [i,m] of modes.entries()){
  const rows=[0,.1].map(stress=>years.map(y=>read(m,y,stress)));
  const [base,wide]=rows.map(list=>summary(list.flat()));
  five.push({label:labels[i],mode:m,base,wide,
    annual:rows[0].map(ledger=>summary(ledger).netR),
    delta:i?change(base.netR,five[i-1].base.netR):null,
    adverseDelta:i?change(wide.netR,five[i-1].wide.netR):null});
}
const hist=archived('ranking-3/funnel').stats,draw=archived('selection-4/review').stats;
const drawing=[['R0',hist.all.independent,hist.custom.independent],['R3',hist.all.scanner,hist.custom.scanner],['R4',draw.all,draw.custom]];
assert.equal(hist.all.n,draw.all.n);assert.equal(hist.custom.n,draw.custom.n);
const fmt=n=>n.toFixed(2);
const delta=(n,d=2)=>n==null?'—':(n>0?'+':'')+n.toFixed(d);
const table=(head,rows)=>[head,head.map(()=>'---'),...rows].map(a=>'| '+a.join(' | ')+' |').join('\n');
const fresh=[['combined','2013–14'],['revised','2011–12'],['scoped','2010']].map(([mode,dates],i)=>{
  const pick=m=>results.totals.filter(r=>r.m===m&&(i===2?r.years[0]===2010:r.years.length===2&&r.years[0]===(i===0?2013:2011)));
  const [chosen,stress]=pick(mode),[old,wide]=pick('measure');
  return {label:labels[i+1],dates,prior:old.netR,result:chosen.netR,n:chosen.n,unknown:chosen.unknown,
    delta:change(chosen.netR,old.netR),adverseDelta:change(stress.netR,wide.netR)};
});
const report=[
 '# Tickspire · Progress by iteration',
 '**Paper bot unchanged.** Each R is the initial simulated risk of that trade. Positive changes mean a higher net result. Negative changes mean a regression. Changes use the displayed two-decimal totals. The 14 journal entries measure how closely the model follows your decisions. A correct match can still lose.',
 '## Same 43 MT5 days · August and September 2026',
 'Every row uses the same 21,660,325 updates. Differences are from the row immediately above. The history includes alternative versions of a round so these are comparisons between experiments. Only closed trades contribute to net R. The journal column counts matching entries out of the same 14. This period was used during development.',
 table(['Model','Journal / 14','Change, entries','W/closed','Unknown','Net R','Change R','DD R','USD'],ticks.map(t=>
   [t.label,t.matches??'—',delta(t.journalDelta,0),t.wins+'/'+t.n,t.unknown,fmt(t.netR),delta(t.delta),fmt(t.drawdownR),fmt(t.usd)])),
 '## Same five years · 2010–14',
 'This is a retrospective comparison. I reran missing policy and year combinations after opening each archive. Each calendar year starts flat. This lets the four policies face the same candles and transaction costs. All drawdowns below use the complete ordered list of resolved results.',
 table(['Model','W/closed','Unknown','Net R','Change R','DD R','USD','Ask +0.10 R','Change R'],five.map(t=>[
    t.label,t.base.wins+'/'+t.base.n,t.base.unknown,fmt(t.base.netR),delta(t.delta),fmt(t.base.drawdownR),fmt(t.base.usd),fmt(t.wide.netR),delta(t.adverseDelta)])),
 table(['Model',...years],five.map(t=>[t.label,...t.annual.map(fmt)])),
 '## First use of each held-out window',
 'The baseline is R4 on the same dates for that row. Windows differ, so comparing one row directly with the next would confound the model change with the year. No test here is a future trading result.',
 table(['Model','Held out','R4 net R','Model net R','Change vs R4','Stress change vs R4','Closed','Unknown'],fresh.map(t=>[
    t.label,t.dates,fmt(t.prior),fmt(t.result),delta(t.delta),delta(t.adverseDelta),t.n,t.unknown])),
 '## Correct source and zone before confirmation',
 'Each drawing must use the intended M5 candle and side, with at least 90% intersection over union by price. Only the rounds that evaluated the same 123 reviews appear. Round 5 retained the round 4 source selector. The latest work concerns rejection and execution, so there is no separate new claim for zone recall.',
 table(['Round','Drawing matched / 123','Rate','Change in percentage points','Custom / 29'],drawing.map(([n,a,b],i)=>
   [n,a.matched,fmt(100*a.matched/123)+'%',i?delta((a.matched-drawing[i-1][1].matched)*100/123):'—',b.matched])),
 '[Full trade audit and model details](analysis.md) · [Interactive chart review](entry-review.html)'
];
save('progress.json',{ticks,five,fresh,drawing,hashes:results.hashes});
writeFileSync(file('progress.md'),report.join('\n\n')+'\n');
console.log(report.join('\n\n'));

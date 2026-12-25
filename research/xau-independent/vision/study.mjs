import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {cases,bars} from '../journal.mjs';
import {epoch,stamp} from '../../xau-coach/tape.mjs';
import {get,save} from './io.mjs';
import {get as old} from '../confirmation/io.mjs';

const journal=JSON.parse(readFileSync(new URL('../../xau-trade-journal/43-44.json',import.meta.url)));
const start=t=>epoch(journal.date+' '+t);
const ledger=old('cases.json').cases;
const rows=cases.filter(e=>e.primary).map(e=>({
  id:e.id,type:e.kind,anchor:e.anchor,side:e.side,band:[e.low,e.high],
  source:e.origin,zoneLabel:e.zoneLabel,lesson:e.lesson,entry:e.entry,
  stop:e.sl,target:e.tp,clock:e.taught?.clock?stamp(e.taught.clock):null
}));
const before=rows.length;
const episodes=[
  {...journal.trades[0],anchor:'08:50',lesson:'A Friday base may still matter on Monday. Preserve the original bounds when the low sweeps the floor. Wait for recovery. The exact first entry clock is unknown.'},
  {...journal.trades[1],anchor:'14:10',lesson:'Keep the lost floor as overhead structure. An early M1 close can clear the local rejection high first. Check the actual reference and timing independently before calculating R.'}
];
const band=[journal.demand.low,journal.demand.high];
for(const v of episodes)rows.push({...v,id:String(v.id),anchor:journal.date+' '+v.anchor,band,
  source:null,zoneLabel:1,clock:null,type:'drawing'});
assert.equal(new Set(rows.map(v=>v.id)).size,rows.length);
const tests=[
  {id:43,cutoff:'08:50',label:'wait',reason:'Closing under the floor cannot certify the later recovery.'},
  {id:43,cutoff:'08:55',label:'recovered',reason:'The completed M5 recovered the entire band. The drawing leaves the original execution time unknown.'},
  {id:44,cutoff:'14:18',label:'wait',reason:'The wick exceeded the rejection high but the M1 close did not.'},
  {id:44,cutoff:'14:19',label:'early scenario',reason:'A green close clears the inferred fixed reference. The floor remains overhead. The delayed quote fell below the reference. Wait for a fresh close.'},
  {id:44,cutoff:'14:20',label:'hold above',reason:'A fresh green close equals the drawn 3643.48. The new delayed ask stays below demand and offers 2.68R. This clock is inferred.'},
  {id:44,cutoff:'14:24',label:'skip late',reason:'The rolling signal is real but the original stop and target offer under 2R.'}
].map(t=>{
  const e=episodes.find(e=>e.id===t.id);
  const end=start(t.cutoff),h=bars('1m',end-1200,end-60);
  assert.equal(h.length,20);
  return {...t,band,cutoff:stamp(end),minutes:h.map(b=>[b.open,b.high,b.low,b.close]),inferred:t.id===44,tradeResult:null};
});
const lessons=ledger.map(({group,id,side,entry,sl,tp,r,low,high,five,minute,result})=>
  ({group,id,side,entry,sl,tp,r,low,high,five,minute,result}));
const observations=get('carry-history.json').ledger;
save('study.json',{schema:1,separateFromEvaluation:true,rows,tests,lessons,
  inferredRejections:observations.map(({start,bar,zone,signal,result})=>({start,bar,zone,signal,outcome:result}))});
function escape(text){
  return String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tickspire · Zone and entry studies</title><style>
body{font:16px/1.55 system-ui,sans-serif;background:#f7f8fa;color:#142944;max-width:940px;margin:28px auto;padding:0 18px}
h1{font:600 clamp(28px,5vw,40px)/1.12 Georgia,serif}h2{font-size:19px}p{margin:.6em 0}
a{color:#215698}section,details{background:white;border:1px solid #dfe6ef;border-radius:9px;padding:14px;margin:9px 0}
summary{font-weight:600;cursor:pointer}span{display:inline-block;color:#a32f49;width:85px}span.up{color:#007565}
button{font:inherit;border:1px solid #d2dbe9;border-radius:6px;color:#184979;background:white;padding:6px 14px;margin:0 5px 7px 0;cursor:pointer}
button[aria-pressed=true]{background:#213559;color:white}nav{position:sticky;top:0;padding-top:10px;background:#f7f8fa}
</style>
<h1>Which close mattered?</h1>
<p><a href="../../xau-trade-journal/43-44-review.html">Step through Trades 43 and 44</a> · <a href="../../xau-trade-journal/README.md">Original journal</a></p>
<section><h2>One zone, two different decisions</h2>
${tests.map(t=>'<p><b>'+t.id+' · '+t.cutoff.slice(11)+' IST · '+t.label+'</b> &nbsp;'+t.reason+'</p>').join('')}
<p>Trade 44’s reference is inferred. Retain the original band at 3644.20–3647.15 and leave its outcome open at capture.</p></section>
<h2>What went wrong on the earlier entries?</h2>
<p>These 2015–16 simulations are reviewed historical examples. The 32 early losses form the original failure group. The eight later losses and twelve positive outcomes provide separate comparisons. Results are in units of initial risk.</p>
<nav>${[['all','All 52'],['early','32 early losses'],['late','8 later losses'],['winner','12 winners']].map(([k,t])=>'<button type="button" data-mode="'+k+'" aria-pressed="'+(k==='all')+'">'+t+'</button>').join('')}</nav>
${lessons.map(r=>'<details data-group="'+r.group+'"><summary><span class="'+(r.r>0?'up':'')+'">'+r.r.toFixed(2)+'R</span>'+escape(r.id+' · '+r.side.toUpperCase()+' · '+r.low+'–'+r.high)+'</summary><p>Entry '+r.entry+' &nbsp; SL '+r.sl+' &nbsp; TP '+r.tp+'</p><p><b>M5</b> &nbsp;'+escape(r.five)+'</p><p><b>M1</b> &nbsp;'+escape(r.minute)+'</p><p><b>After entry</b> &nbsp;'+escape(r.result)+'</p></details>').join('')}
<script>const b=document.querySelectorAll('button');b.forEach(btn=>btn.onclick=()=>{b.forEach(v=>v.setAttribute('aria-pressed',v===btn));document.querySelectorAll('details').forEach(row=>row.hidden=btn.dataset.mode!=='all'&&row.dataset.group!==btn.dataset.mode)})</script></html>`;
assert(!html.includes('undefined'));
writeFileSync(new URL('studies.html',import.meta.url),html);
console.log('Journal scenarios',before,'+',rows.length-before,'historical cases',lessons.length);

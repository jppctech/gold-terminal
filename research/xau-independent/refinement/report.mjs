import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {data,load,local,hash} from './snapshot.mjs';
import {overlap,matches} from './engine.mjs';

const E=load('evaluation.json'), A=load('alternatives.json'), rows=E.results;
const gate=load('journal.json'), selective=load('selective-journal.json'), reserve=load('reserve-results.json');
const ticks=load('regression.json').runs[0], soft=load('selective-regression.json').runs[0];
const gpu=load('parity.json'), manifest=load('manifest.json');
const overlay=JSON.parse(readFileSync(new URL('../editor-suggestions.json',import.meta.url)));
assert.equal(overlay.batch,data.digest);
assert.equal(hash(readFileSync(local('gpu.json'))),gpu.sha256);
assert.equal(E.digest,manifest.digest);
assert.deepEqual(overlay.summary,A.summary);
const examples=new Map(data.rows.map(r=>[r.key,r]));
const checks=new Map(A.checks.map(r=>[r.name,r]));
const hr=t=>new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const range=z=>z.low.toFixed(2)+'–'+z.high.toFixed(2);
const band=z=>hr(z.source).slice(11)+' · '+range(z);
const pct=x=>(x*100).toFixed(1)+'%';
const base='http://127.0.0.1:47831/#';
const link=name=>'['+name+']('+base+name+')';
const num=(list,fn)=>list.filter(fn).length;
const ids=(list,fn)=>list.filter(fn).map(r=>link(r.case)).join(', ');
const any=c=>c.first||c.second||c.third;
const reaction=(r,z)=>{
  const [, ,h,l,c]=examples.get(r.key).five.find(o=>o[0]===r.test);
  if(h<z.low||l>z.high)return 'No touch';
  if(z.side==='long'?c<z.low:c>z.high)return 'Closed through';
  const sweep=z.side==='long'?l<z.low:h>z.high,clear=z.side==='long'?c>z.high:c<z.low;
  return (sweep?'Sweep':'Touch')+(clear?', clear':', inside');
};
const audit=r=>{
  const check=checks.get(r.case),v=r.cv.zone,z=r.zone;
  if(check.first)return 'Matched';
  const why=!r.alternatives?'Later source':v.source!==z.source?'Source differs':
    v.low<z.low&&v.high>z.high?'Both too wide':v.low>z.low&&v.high<z.high?'Both too narrow':
    v.high===z.high?'Low '+(v.low<z.low?'too low':'too high'):v.low===z.low?'High '+(v.high>z.high?'too high':'too low'):'Both edges differ';
  return why+(check.second?' · alternate band matched':check.third?' · alternate source matched':'');
};
const report=[];
const add=(...lines)=>report.push(...lines,'');
const table=(head,values)=>{
  const row=arr=>'| '+arr.map(s=>String(s).replaceAll('|','&#124;').replace(/\s+/g,' ')).join(' | ')+' |';
  add(row(head),row(head.map(()=> '---')),...values.map(row));
};
assert.equal(rows.length,100);
assert.equal(rows.filter(r=>r.notes).length,26);
for(const r of rows)assert.equal(matches(r.cv.zone,r.zone),checks.get(r.case).first);
const result=E.cv,s=A.summary;
const folders=Object.groupBy(rows,r=>r.selectedShape);
const priority=data.rows.filter(r=>overlay.rows[r.key].priority);
add('# Tickspire · First 100 XAUUSD zone reviews',
  '', '**Decision**  Use the new suggestions in the editor. Keep paper execution unchanged. The first choice matched '+result.learned.match+' drawings, 18 more than before. Substituting these zones in the research scanner reduced matching journal entries from 4 to 1 of 14.',
  '', '[Review 24 disputed cases]('+base+'priority) · [All 140 new cases]('+base+'next) · [78 journal comparisons]('+base+'journal)',
  '', 'Case links open the project editor. Launch review-zones.cmd first if it is offline. All times are IST. The results below describe the frozen first 100 decisions even if later edits are made.');
add('## What your edits teach',
  '', 'You kept all 100 zones after editing. You changed 67 bands, including 22 source times, split evenly between earlier and later candles. You kept the original direction on 50 demand and 50 supply examples. This set cannot establish which zones to reject or how often a fresh scan picks the correct side.',
  '', '- **Find the candle where the push failed.** In '+link('Z005')+' the red candle you chose was five bars earlier. In '+link('Z002')+' the last green push failed. In '+link('Z003')+' the next candle failed to close above a hammer. A rejection wick can belong to the losing side. In '+link('Z001')+' the nearby rejected doji made the full red candle relevant.',
  '- **Size changes the wick rule.** Among 58 selected candles whose relevant wick exceeded 60% of the body, you chose 28 full ranges, 15 exact wicks and 15 custom bands. Compare '+link('Z004')+' at 118% with '+link('Z013')+' at 168%. You kept the latter small candle whole. In '+link('Z006')+' a 0.05 manual adjustment left 95.5% overlap with the original wick.',
  '- **A second candle can set the other edge.** In '+link('Z039')+' the high at 5080.81 and a nearby high at 5077.10 nearly reproduce your 5077.06–5080.81 supply. In '+link('Z041')+' a low two bars earlier at 3346.51 is near your demand edge at 3346.47. These are plausible anchors inferred from your notes. '+link('Z018')+' and '+link('Z048')+' also point to another wick.',
  '- **Small bases can span two bodies.** '+link('Z086')+' uses the complete combined range of the source and next candle, 2634.47–2636.20. '+link('Z008')+' and '+link('Z012')+' combine opposing candles around a low. A sharp departure alone does not tell us which edge you wanted.',
  '- **Separate the drawing from entry permission.** You recorded 89 Take, 7 Skip and 4 Undecided. '+link('Z007')+' was a risky Take despite a strong approach. '+link('Z021')+' was a Skip on a strong close through demand. '+link('Z029')+' was a Skip pending fresh 1m evidence. These are judgments at the chart, with no realized outcome implied.');
add('## How close the bot gets',
  '', 'A match requires the same source candle, the same side and at least 90% price intersection divided by price union. Average overlap measures price only. Each month was excluded in turn during fitting. The 26 later cases also have a forward check fitted on 74 earlier cases. These are development checks on reviewed examples. All 26 later cases were Take, so they do not test the ability to abstain.');
table(['Method','Matched / 100','Mean overlap','Jan–Apr 2026 / 26','Mean overlap'],[['original','Original proposal'],['literal','Wick above 60% of body, otherwise full'],['full','Always full'],['learned','Revised first choice']].map(([k,title])=>[title,result[k].match,pct(result[k].meanIoU),E.forward[k].match,pct(E.forward[k].meanIoU)]));
table(['Your choice','Cases','Original matches','Revised matches','Any of three options','Source matches'],Object.entries(folders).map(([k,list])=>[k,list.length,E.byStyle[k].original.match,E.byStyle[k].learned.match,num(list,r=>any(checks.get(r.case))),E.byStyle[k].learned.source]));
add('**Main failure**  The model chose 86 full ranges and 14 wicks. It found 45 of 56 full candles, 7 of 19 wicks and no exact structural matches among 25 custom bands. It kept the proposed source on all 100 cases. The alternatives recovered 11 additional cases, including three custom drawings. Having a match somewhere in the list on '+s.any+' cases still requires someone to choose it.',
  '', 'The revised first choice corrected '+result.improved+' misses and lost '+result.regressed+' old matches. The regressions are '+ids(rows,r=>r.matches90&&!checks.get(r.case).first)+'.',
  '', 'The second origin found '+s.otherSource+' of 22 moved sources, with five matching the band as well. Eight replacement sources fall outside the initial candidate window. They teach later geometry only. These cases are '+ids(rows,r=>!r.alternatives)+'.');
add('## What changed at the return',
  '', 'The category describes the original test. The two right columns remeasure the same 5m bar against the corrected zone. For example, 14 of 16 original near misses made contact. '+link('Z035')+' and '+link('Z036')+' still missed, so Take alone cannot stand in for a fill.');
table(['Original group','Cases','Take / Skip / Undecided','First matches','Corrected touches','Closed through'],Object.entries(Object.groupBy(rows,r=>r.category)).map(([k,list])=>[k,list.length,['take','skip','undecided'].map(t=>num(list,r=>r.trade===t)).join(' / '),num(list,r=>checks.get(r.case).first),num(list,r=>reaction(r,r.zone)!=='No touch'),num(list,r=>reaction(r,r.zone)==='Closed through')]));
add('Six of seven skips had an original close through. After redrawing, '+link('Z069')+' closed just inside the band. At a 0.5 cutoff the experimental filter on your corrected bands recognized 6 of 7 skips but also blocked 20 of 89 Takes. It missed the confirmation issue in '+link('Z029')+'. The four undecided cases stayed out of that fit. This score is diagnostic and does not control an order.');
add('## Paper replay and promotion',
  '', 'The historical scanner must discover the source on its own. Each journal group was excluded from the earlier scanner fit in turn. The revised version changes eligible zones at formation. The selective version requires at least two thirds of the relative support before changing one. A matched entry needs the band and event, the taught confirmation time, and a simulated position at an available quote. It does not require identical exit prices.');
const metrics=[['Drawings with matching band and event','drawings','correctEventAndBand'],['Drawings matched and selected','drawings','selectedBand'],['Eligible matched entries','eligible','matchedEntry'],['Eligible selected targets within 0.50','eligible','target'],['Negative cases passing selection and confidence','negatives','accepted']];
table(['Journal measure','Earlier research','Revised','Selective'],metrics.map(([title,group,key])=>[title,...[gate.stats[group].before,gate.stats[group].after,selective.stats[group].after].map(o=>o[key]+'/'+o.n)]));
add('Journal 05 lost the lower part of supply when the model narrowed it to a wick. Journal 16 and 22 expanded demand into the full candle. All three lost the matching event or band. Journal 34 still matched. Cases 33 and 35 remained below the existing 2R requirement. Case 42 changed from a confidence veto to a different origin.');
table(['Eligible journal view','Earlier band','Revised band','Revised decision','Selective decision'],gate.rows.flatMap((r,i)=>r.eligible?[[r.id,r.held.before?range(r.held.before):'—',r.after.before?range(r.after.before):'—',r.after.decision,selective.rows[i].after.decision]]:[]));
add('### Independent replay checks',
  '', 'Each cell reports net R, completed trades and unresolved trades. R divides each simulated result by its own initial risk. Unresolved results are excluded from the sum. The reused MT5 window contains 43 sessions from August–September 2026. Its current paper simulation showed +0.94R but −204.24 in dollar P&L. Different trade risk sizes change those totals.',
  '', 'The separate [July–September 2021 minute archive](https://github.com/3650326613-png/dukascopy_xauusd_1m_data/tree/1d8e4c008fe177be455f6de05f5057ebdde901ae) was locked before this comparison. It contains '+reserve.kept.toLocaleString('en-US')+' paired bid/ask bars after removing unchanged flat quotes and has '+reserve.gaps+' time gaps. The stress run adds 0.10 to ask prices. Intraminute order and quote latency remain uncertain. The small counts make these poor estimates of future returns.');
const cell=v=>(v.netR>0?'+':'')+v.netR.toFixed(2)+'R · '+v.n+' / '+v.unknown;
table(['Policy','Reused MT5 ticks','Reserved next open','Reserved stressed'],[['current','Current paper',ticks.current],['independent','Earlier research',ticks.baseline],['reviewed','Revised',ticks.after],['selective','Selective',soft.after]].map(([name,label,mt])=>[label,cell(mt),...['nextOpen','adverse'].map(p=>cell(reserve.runs.find(v=>v.name===name&&v.protocol===p)))]));
add('The earlier January–June 2021 replay produced +9.88R for the revised model and −1.23R for the selective model at the next open. A full minute delay expired all orders. The better early result did not repeat on the reserved quarter. Neither variant qualifies for automatic promotion. The reserved quarter is now a regression sample.',
  '', 'The '+gpu.device+' export and CPU fit agreed on all '+gpu.identicalViews+' views. Maximum difference across '+gpu.coefficients+' weights was '+gpu.maxError.toExponential(2)+'. The training notebook used numeric features and labels. The free-text notes stayed local.');
add('## Next review',
  '', 'The editor refreshed 140 proposed zones and 78 journal comparisons, changing '+s.updated+' and '+s.journalChanged+' respectively. The 78 views include alternative readings of the same trades. The 100 saved answers remain separate from predictions.',
  '', 'The priority queue takes two demand and two supply examples per original test type, based on model disagreement. Use **Wick to wick** or **Combine candles** to specify the supporting 5m candle. Choose **Keep**, **Reject** or **Unsure** separately from trade intent. Record the 1m trigger or veto before revealing later bars.',
  '', 'These cases target ambiguity. Keep a separate sample of ordinary cases for scoring and do not use a hand-picked queue to estimate the win rate.');
table(['Test group','Demand','Supply'],Object.entries(Object.groupBy(priority,r=>r.category)).map(([k,list])=>[k,...['long','short'].map(side=>list.filter(r=>r.zone.side===side).map(r=>link(r.name)).join(', '))]));
add('## All 100 reviews',
  '', 'Click a case for the saved chart and its held-out comparison. The purple band is your saved decision on those charts. Times beside bands are 5m origins. The test date and time are IST. “Clear” means the test closed back beyond the inner edge. Overlap compares your band with the first choice. “Later source” means the chosen candle was outside the formation window.');
for(let i=0;i<100;i+=20){
  const chunk=rows.slice(i,i+20);
  add('### '+chunk[0].case+' to '+chunk.at(-1).case);
  table(['Case','5m test','Choice','Your zone','Model zone','Overlap','Diagnosis','Original group','Corrected test','Trade'],chunk.map(r=>[link(r.case),hr(r.test),r.zone.side+' · '+r.selectedShape,band(r.zone),band(r.cv.zone),pct(overlap(r.cv.zone,r.zone)),audit(r),r.category,reaction(r,r.zone),r.trade]));
}
add('## Saved notes','', 'These are the reviewer’s own observations. The standalone report keeps them local.');
table(['Case','Note'],rows.filter(r=>r.notes).map(r=>[link(r.case),r.notes.replaceAll('<','&lt;').replaceAll('>','&gt;')]));
writeFileSync(local('analysis.md'),report.join('\n'));
console.log('Reviewed',rows.length,'cases and',priority.length,'priority links');

import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {file,get,save} from './io.mjs';
import {get as old} from '../confirmation/io.mjs';
import {lock,windows,modes} from './lock.mjs';
import {summary,stamp} from '../../xau-coach/tape.mjs';
const signature=lock(),review=get('review.json'),stats=review.stats,development=get('ticks-R6.json');
const earlier=old('progress.json'),journal=get('journal.json'),boundary=get('boundary.json'),diagnostic=get('diagnostic.json');
const fresh=windows.map(w=>get('market-'+w+'.json')),history=[2010,2011,2012,2013,2014].map(y=>get('market-'+y+'.json'));
assert([development,boundary,diagnostic,journal,...fresh,...history].every(d=>d.signature===signature));
assert.equal(get('trace.json').sig,signature);
assert(boundary.runs.every(t=>t.same&&t.equalTrades));
assert.equal(development.stats.ticks,21660325);
assert.equal(journal.rows.filter(t=>t.eligible).length,14);
assert.equal(journal.rows.filter(t=>t.negative).length,7);
const runs=(m,feed='ticks',s=0)=>fresh.map(t=>t.runs.find(v=>v.feed===feed&&v.mode===m&&v.stress===s));
const all=(...args)=>runs(...args).flatMap(t=>t.ledger);
const money=n=>n.toFixed(2);
const change=(x,y=0)=>(x>y?'+':'')+(x-y).toFixed(2);
const percent=(n,total)=>(100*n/total).toFixed(2)+'%';
const names=['MT5 ticks','Bid/ask M1','M1 ask +0.10'];
const tab=(head,rows)=>[head,head.map(()=>'---'),...rows].map(a=>'| '+a.join(' | ')+' |').join('\n');
const tally=t=>[t.wins+'/'+t.n,t.unknown,money(t.netR),money(t.drawdownR),money(t.usd)];
const ticks=earlier.ticks.concat({label:'R6 · Zone competition',...development.metrics,matches:journal.stats[1].match});
const rev=[['R4 / R5c','r4'],['R6a · Broad comparisons','a6'],['R6b · Two-model agreement','b6'],['R6 · Local checks','r6']];
const after=rev.map(([v,k])=>[v,stats.all[k].source,stats.all[k].match,percent(stats.all[k].match,123),stats.custom[k].match,
  stats.moved[k].match,stats.later[k].match,stats.all[k].gains,stats.all[k].losses]);
const oos=[],rows=[],perMonth=[];
for(const [i,[feed,stress]] of [['ticks',0],['paired',0],['paired',.1]].entries()){
  for(const mode of modes){
    const batch=runs(mode,feed,stress),metrics=summary(all(mode,feed,stress));
    const record={mode,feed,stress,metrics,annual:batch.map(t=>t.metrics.netR)};
    const inc=mode==='R4'?'—':change(metrics.netR,oos.at(-1).metrics.netR);
    oos.push(record);rows.push([names[i],mode,...tally(metrics),inc]);perMonth.push([names[i],mode,...record.annual.map(money)]);
    for(const v of batch)assert.deepEqual(summary(v.ledger),v.metrics);
  }
}
const tickDays=Object.keys(get('freeze.json').quotes);
const updates=runs('R6').reduce((s,t)=>s+t.stats.ticks,0);
const kept=fresh.reduce((s,t)=>s+t.coverage.kept,0);
const changes=tickDays.map(day=>{
  const val=m=>all(m).filter(t=>stamp(t.entryTime).startsWith(day)).reduce((s,t)=>s+(t.r??0),0);
  const a=val('R5c'),b=val('R6');return {day,a,b,d:b-a};
}).filter(x=>Math.abs(x.d)>1e-8);
const sum=changes.reduce((s,t)=>s+t.d,0);
assert(Math.abs(sum-(oos[2].metrics.netR-oos[1].metrics.netR))<.011);
const five=earlier.five.concat({label:'R6 · Zone competition',base:summary(history.flatMap(t=>t.runs[0].ledger)),
  wide:summary(history.flatMap(t=>t.runs[1].ledger)),annual:history.map(t=>t.runs[0].metrics.netR)});
const probe=['R5c','R6'].map(m=>{
  const data=diagnostic.report.filter(t=>t.mode===m);return [m,summary(data.slice(0,3).flatMap(t=>t.ledger)),data[3].metrics];
});
const drawings=earlier.drawing.map(([label,r,c])=>[label,r.picked,r.matched,c.matched]).concat([['R5c',62,52,13],['R6',stats.all.r6.source,stats.all.r6.match,stats.custom.r6.match]]);
const zoneRows=drawings.map(([v,source,n,custom],i)=>[v,source,n,percent(n,123),i?change(100*n/123,100*drawings[i-1][2]/123):'—',custom]);
const ledger=[['month','feed','ask_stress','model','side','source_ist','low','high','M5_ist','confirmation_ist','entry_ist','entry_epoch','entry','sl','tp','initial_rr','planned_usd','score','result','realized_r','pnl_usd','exit_ist','review']];
for(const {window,runs:rs} of fresh)for(const {feed,stress,mode,ledger:trades} of rs)for(const t of trades)
 ledger.push([window,feed,stress,mode,t.side,stamp(t.source),t.low,t.high,stamp(t.anchorTime),stamp(t.confirmed),stamp(t.entryTime),t.entryTime,t.entry,t.sl,t.tp,t.rr,t.risk,t.score,t.result,t.r,t.pnl,t.exitTime?stamp(t.exitTime):null,t.review]);
const out=(name,s)=>writeFileSync(file(name),s);
const csv=x=>typeof x==='number'?String(x):'"'+String(x??'').replaceAll('"','""')+'"';
out('paper-trades.csv',ledger.map(r=>r.map(csv).join(',')).join('\r\n')+'\r\n');
const diagnostics=review.byMonth.map(t=>[t.id,stamp(t.a),t.custom,t.moved,t.target.side,stamp(t.target.source),t.target.low,t.target.high,
 t.available,t.r4.match,t.r6.match,t.r6.rank,...[t.r4,t.r6].flatMap(x=>[x.draw?.source?stamp(x.draw.source):null,x.draw?.low,x.draw?.high,x.iou]),t.r6.why]);
out('zone-audit.csv',[['case','return_ist','custom','relocated','side','source_ist','low','high','available','r5_match','r6_match','rank','old_source','old_low','old_high','old_iou_if_source','r6_source','r6_low','r6_high','r6_iou_if_source','decision'],...diagnostics].map(r=>r.map(csv).join(',')).join('\r\n')+'\r\n');
save('results.json',{signature,updates,kept,ticks,oos,changes,five,probe,stats,journal:journal.stats});
const lines=[
'# Tickspire · R6 zone competition',
'**Keep the installed paper bot unchanged.** R6 improved strict drawings from 52 to 59 on 123 reviewed returns. The 66-day tick test lost 10.03R, a 1.83R improvement over R5c. Only six days account for the change. Removing the best day leaves '+change(sum-Math.max(...changes.map(t=>t.d)))+'R of relative performance. Journal matches stayed at five. This evidence does not clear the promotion criteria.',
'[Browse all 123 charts](zones.html) · [Zone audit](zone-audit.csv) · [Test trades](paper-trades.csv) · [Verified weights](gpu.json) · [Colab notebook](R6-Colab.ipynb)',
'## Comparison with earlier rounds',
'One strict match requires the same M5 candle, direction and at least 90% price intersection over union. The source column ignores width. A drawing can be right even if the entry should be skipped. Only comparable reviews appear. R5 kept the R4 drawing system.',
tab(['Version','Source / 123','Strict / 123','Strict rate','Change in pp','Custom / 29'],zoneRows),
'## Which candidates did R6 prefer?',
'Each test used a book drawn without the review month. The later column holds out January–April 2026 review labels together. The journal and pre-existing market models cover other periods including later dates. These reviews guided design, so neither column measures independent future performance. Gains and losses use R4/R5c as the reference.',
tab(['Variant','Source','Strict','Rate','Custom / 29','Relocated / 28','Later / 30','Gains','Losses'],after),
'The full fit used 1,444 comparisons from 111 reviews, including 18 source-only groups at reduced weight. The local model saw 136 close comparisons. The other 12 reviews stayed in the denominator. The first model compares the launch, test depth, swing and recovery with rivals. The second adds reversal and nearby wick evidence. The third gives a defended multi-candle alternative more room to displace a simple wick and requires confirmation before a pause replaces a swing. The extra local comparison never directly overrode the final winner on these 123 reviews. Gains cannot be credited to that head alone.',
'Of 92 returns with a strict option available, R6 picked 59 ('+percent(59,92)+'). It fixed '+review.byMonth.filter(t=>t.r6.match&&!t.r4.match).map(t=>t.id).join(', ')+'. Z118 regressed. R6 changed 14 choices altogether. The intended band ranked in the first three on 79/123. Of the 64 unresolved cases, 33 lost to another candle, 23 had incorrect boundaries, five lacked the source and three failed the contact check. Of 29 custom zones, 14 matched, four lost a competition, nine missed the edges and two lacked a source.',
'**Z060 recovered.** The old wick at 5004.99–5007.00 lost to the earlier confirmed band at 5004.99–5012.05. That band shares 94.26% price IoU with the reviewed 5004.95–5012.44. **Z118 regressed.** R6 ranked the prior evening’s 3243.41–3247.76 supply above the intended 06:35 IST candle at 3238.92–3243.36, which came third. R5c had the drawing right but considered the reaction weak.',
'**Main remaining weakness.** On the 28 manual source changes, 17 intended bands were available. Five won, 12 lost the competition, six had incorrect boundaries and five lacked the source. Four examples (Z019, Z031, Z051, Z084) put the selected origin one bar before the requested full candle. A local preference model with a high override threshold did not solve them.',
'## Market test · May–July 2026',
'All three policies started flat each month. The test used '+tickDays.length+' broker days and '+updates.toLocaleString('en-US')+' tick updates. The first May file included '+boundary.warm.toLocaleString('en-US')+' April warm-up updates. Dropping the 120 pre-May minutes left all three May ledgers byte-for-byte identical as JSON. The paired feed retained '+kept.toLocaleString('en-US')+' synchronized M1 bars after removing padded flats. It used next-minute opens, then a separate run with 0.10 added to ask prices. The feeds cover the same market months. Do not pool their results. These dates were reserved for this model family. Other research used the dates, and later journal examples contributed to the base model. This is a backward historical test.',
'R is profit or loss divided by the simulated initial risk. Wins and drawdown use completed trades. Unknowns are excluded from net R and USD. The six unresolved R6 tick trades encountered quote gaps. Each change compares the displayed net result with the previous version on the same feed. Positive changes can still represent a loss.',
tab(['Feed','Policy','Wins/closed','Unknown','Net R','Max DD R','Paper USD','Change R'],rows),
tab(['Feed','Policy','May R','June R','July R'],perMonth),
'### Why MT5 changed',
tab(['Entry date IST','R5c R','R6 R','Difference R'],changes.map(t=>[t.day,money(t.a),money(t.b),change(t.d)])),
'R6 changed 71 candidate choices. Only three R6 fills used the direct replacement at that M5 close. Other changes propagated through the existing side-wide rejection block or an open position. The trace replay reproduced all six tick ledgers for R5c and R6 exactly.',
'- May 21 and July 10 illustrate the same flaw. An earlier weak short could block unrelated shorts until price moved back below the old supply or the source expired. R6 skipped two May losses, but also missed the July 10 winner worth 2.21R. Those gains cannot all be called better zone reading.',
'- May 26 and June 11 changed the stop or the entry minute on trades that still lost. On June 4 the alternative 09:15 long zone raised planned risk to $64.44. The sizing rule prevented a fill and avoided an R5c loss.',
'- July 21 at 22:35 IST the source moved from 20:40 to 20:35. The lower edge changed from 4069.08 to 4065.52 and the stop from 4067.68 to 4064.33. R6 reached the same 4083.41 target instead of stopping out. R5c caught a second long while R6 remained open. The net day difference was only +0.90R.',
'### Rejected follow-up experiment',
'After seeing the test, I allowed a complete M5 bar entirely through the far edge to release the old side-wide veto. This changed eligibility too broadly. It is an attribution diagnostic only and is excluded from the frozen R6 result.',
tab(['Version with early reset','Wins/closed','Unknown','Net R','DD R','USD','43-day dev R'],probe.map(([k,p,d])=>[k,...tally(p),money(d.netR)])),
'## Journal and common historical benchmarks',
'The 14 eligible cases used the original grouped journal exclusions. Seven skip controls stayed closed. Exact source and geometry at the correct entry time are required. Targets are assessed separately under the prior journal tolerance.',
tab(['Policy','Opened / 14','Entry match / 14','Target match / 14','Skip errors / 7'],journal.stats.map(t=>[t.name,t.opens,t.match,t.tp,t.bad])),
'Case 39 explains the extra fill. The learned choice was a prior-day wick at 3896.10–3900.92. The reviewed demand was 3900.82–3902.63. The new choice reduced planned risk enough to open at 3902.19, but the source remained wrong. Cases 33 and 38 correctly failed 2R at 1.899R and 1.709R.',
'### Same 43 MT5 development days · August–September 2026',
'All versions used 21,660,325 updates. Each change compares adjacent rows. On September 7 and 25 R6 added losses of about 1.00R and 1.03R. It also avoided an August 6 loss of about 1.04R.',
tab(['Version','Journal / 14','Wins/closed','Unknown','Net R','DD R','USD','Change R'],ticks.map((t,i)=>[t.label,t.matches??'—',...tally(t),i?change(t.netR,ticks[i-1].netR):'—'])),
'### Same five previously tested years · 2010–14',
'All years start flat. The cumulative drawdown uses the ordered closed trades. The R6 column is retrospective. R6 improved relative to R5c here while remaining below R4.',
tab(['Version','Wins/closed','Unknown','Net R','DD R','USD','Change R','Ask +0.10 R'],five.map((v,i)=>[v.label,...tally(v.base),i?change(v.base.netR,five[i-1].base.netR):'—',money(v.wide.netR)])),
'## Verification and next step',
'Colab returned a Tesla T4 fit using CuPy and small CPU linear solves. Every one of 6,642 candidate orders agreed with the independent PyTorch CPU calculation. Maximum numerical difference was below 2 × 10⁻¹⁵. The model has no date, case ID, absolute price, stop, outcome or target input. Checks covered completed bars, formation, M1 timing, entry hours, daily limit, risk, 2R and confirmation. No installed trading policy changed.',
'Before another training run, obtain blind choices between closely competing candles on new charts, including a “neither” option. Include adjacent reversals and old levels on the opposite side of price. Test whether a newly established swing can release a prior veto without reopening every weak visit. Keep the current labels for regression. Reserve later forward paper observations for promotion.',
'Frozen run identifier `'+signature+'`. [Training plan](../../competition/PLAN.md) · [Variant decisions](../../competition/DECISION.md) · [Numerical checks](parity.json) · [Journal evidence](journal.json) · [Aggregate results](results.json)'
];
out('results.md',lines.join('\n\n')+'\n');
console.log({signature,updates,kept,changes:changes.length,ledger:ledger.length-1,drawings:diagnostics.length});

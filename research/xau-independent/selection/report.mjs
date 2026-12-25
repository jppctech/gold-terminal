// Read-only analysis of completed, locked experiments. Nothing here is an input to the scanner.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {file,get,digest} from './io.mjs';
import {compile} from './model.mjs';
import {canEnter,rules} from '../../../lib/xau-zone-bot.mjs';
const run=get('results.json'),rev=get('review.json'),journal=get('journal.json'),dev=get('manifest.json'),fit=get('gpu.json');
const parity=get('parity.json'),lock=get('lock.json');
assert.equal(run.signature,digest(JSON.stringify(lock)));
assert.equal(parity.sha256,digest(readFileSync(file('gpu.json'))));
assert.equal(fit.digest,dev.digest);
const rows=JSON.parse(readFileSync(file('trade-review.html'),'utf8').split('id="tape">')[1].split('</script>')[0]).list;
const combined=rows.filter(t=>t.group==='fresh'),alone=rows.filter(t=>t.group==='only');
const same=combined.filter(t=>t.priorRun),changed=same.filter(t=>t.tp!==t.priorRun.tp);
const known=combined.filter(t=>t.r!=null),wins=known.filter(t=>t.r>0),loss=known.filter(t=>t.r<0);
const labels=get('trades.json').filter(t=>t.r!=null&&new Date(t.entryTime*1000).getUTCFullYear()===2023);
const trained=compile(fit,'all','to2023'),examples=get('lessons-2023.json').examples;
const named={current:'Tickspire paper',r3:'Round 3',sources:'New sources only',both:'New sources + targets'};
const sum=(rows,f)=>rows.reduce((s,t)=>s+f(t),0);
const avg=(rows,f)=>sum(rows,f)/rows.length;
const dec=(n,k=2)=>Number.isFinite(n)?n.toFixed(k):'—';
const ist=t=>new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const ids=a=>a.map(v=>v.id).join(', ');
const band=z=>z?z.side+' '+dec(z.low)+'–'+dec(z.high):'None';
const at=z=>z?ist(z.source).slice(5)+' · '+band(z):'None';
function auc(a,label,score){
  const x=a.map(t=>[score(t),label(t)]).sort((a,b)=>a[0]-b[0]);
  let pairs=0,neg=0;
  for(let i=0;i<x.length;){
    let j=i,k=0;
    while(j<x.length&&x[j][0]===x[i][0])k+=+x[j++][1];
    const tied=j-i-k;
    pairs+=k*(neg+tied/2);
    neg+=tied;i=j;
  }
  return pairs/(neg*(x.length-neg));
}
const stats=a=>[a.length,a.filter(t=>t.r>0).length,a.filter(t=>t.r<0).length,a.filter(t=>t.r==null).length,dec(sum(a,t=>t.r??0))];
const p=[];
function table(headers,items){
  const row=values=>'| '+values.map(c=>String(c??'—').replaceAll('|','/')).join(' | ')+' |';
  p.push([row(headers),row(headers.map(()=>'---')),...items.map(row)].join('\n'));
}
for(const t of run.ledger){
  assert(t.rr>=rules.minR-1e-9&&t.risk<=rules.maxRisk+1e-8&&canEnter(t.entryTime)&&t.confirmed===t.entryTime);
}
assert.deepEqual(stats(combined),[64,12,40,12,'-12.59']);
assert.equal(changed.length,7);
assert.equal(loss.filter(t=>t.path.best<1).length,32);
const ticks=get('ticks-both.json').stats.ticks;
const gates=run.runs.filter(r=>r.name==='both'&&r.protocol==='nextOpen');
p.push('# Tickspire · XAUUSD zone and execution review',
'**Decision — keep the existing paper bot.** The candidate selected 52 of 123 reviewed drawings and reproduced 5 of 14 eligible journal entries. The combined scanner lost 12.59R on the two archived years and had 22.86R peak-to-trough drawdown on resolved trades. The previous research model lost 7.79R and had 15R drawdown. No broker execution or promotion.',
'[Inspect the trades offline](trade-review.html) · [Open the 16 custom misses](http://127.0.0.1:47831/#unmatched) · [All custom zones](http://127.0.0.1:47831/#selection) · [123 reviewed drawings](http://127.0.0.1:47831/#reviewed)',
'## 1 · What changed',
'The scanner gives a two-candle reversal the time of the first source. The second wick may set a deeper extreme, but confirmation requires a reclaim and a departure. A later confirming pivot creates a new, unarmed version with a new confirmation time. It cannot change an earlier return. A learned source score competes with structural checks for full candles, impulses, pairs and wick boundaries. These checks were developed on the review examples.',
'The objective is chosen from prior opposing pivots using prominence on both sides, departure, intactness, nearby peaks and prior reactions. A strong intervening swing or a protected shelf can cap the target. A later M5 update can only tighten it. The chooser cannot see the entry, stop or reward requirement. A fresh M1 break and the next quote still have to qualify.',
'### Drawing accuracy',
'A match needs the original M5 candle, direction and at least 90% overlap by price intersection divided by union. The drawing reviews exclude the review month from the source and boundary fits. The development process used these examples, so this measures reproduction. It cannot establish unseen accuracy.');
const drawings=rev.data,custom=drawings.filter(r=>r.custom);
table(['Stage','All · R3','All · R4','Custom · R3','Custom · R4'],[
 ['Reviewed',123,123,29,29],...Object.entries({drawing:'Correct drawing available',picked:'Right source and side selected',matched:'Drawing selected',strong:'Drawing selected and rejection accepted'}).map(([k,label])=>
 [label,...[drawings,custom].flatMap(a=>['before','now'].map(v=>a.filter(r=>r[v][k]).length))])]);
const misses=custom.filter(t=>!t.now.matched);
p.push('There were '+drawings.filter(r=>!r.before.matched&&r.now.matched).length+' gains and six regressions. Regressions were '+ids(drawings.filter(r=>r.before.matched&&!r.now.matched))+'. The custom gains were '+ids(custom.filter(r=>!r.before.matched&&r.now.matched))+'. The earlier candidate pool contained 101 drawings before the final boundary refinements. The locked scanner retained 95. With the 2025 source and geometry fits applied to the 2026 reviews, '+rev.stats.forward.matched+' of '+rev.stats.forward.n+' matched.',
'### All custom misses',
'The failure column gives the first missing step. Nine lack the right boundaries at the intended source. Five had a qualifying drawing that lost to another candle. Two lack an active source. Only three of these 16 ultimately selected the intended candle. Times are IST.');
table(['ID','Failure','Reviewed source and band','Closest band on that source','Actual selection'],misses.map(t=>[t.id,t.now.reason,at(t.target),band(t.now.visible),at(t.now.selected)]));
p.push('Z041 is a ranking error. The intended zone was 3345.21–3346.47 and the scanner had 3345.21–3346.45 available. It selected an older candle. Z058 is a boundary error. It got the candle and upper edge right but used 4520.60 instead of 4522.49 at the lower edge. In Z074 and Z075 the requested candle never reached the active set at the test.',
'## 2 · Journal and skip controls',
'An entry match requires the correct source, direction, 90% overlap, same M5 contact type, recorded confirmation time and a fill. The fill price may differ from a drawn price. A target match needs the intended source and an M5 objective within 0.50 of the recorded target. The two tests are separate. This replay uses grouped base-model fits, with the revised zone selectors fitted on the review set. It is a diagnostic on known examples.');
table(['Eligible windows','Source','Zone + contact','Any open','Matched entry','Matched target','Skip controls opened'],['r3','sources','both'].map(k=>{
  const v=journal.stats.eligible[k];return [named[k],v.chosen,v.correct,v.opened,v.matchedEntry,v.matchedTarget,journal.stats.negative[k].opened];
}));
table(['Case','Recorded TP','R3 TP','R4 TP','R4 target reason','Window result','First mismatch or check'],journal.rows.filter(t=>t.eligible).map(t=>{
  const b=t.both;return [t.id,dec(t.expected),dec(t.r3.goal?.price),dec(b.goal?.price),b.goal?.why,b.matchedEntry?'Matched':b.opened?'Other fill':'No fill',b.matchedEntry?b.entry?.decision:b.why];
}));
p.push('Trade 35 improved. The previous 4113.46 objective gave 1.629R. The new 4106.29 objective came within 0.35 of 4106.64 and the simulated quote passed. Trades 34 and 37 lost their target matches. Trade 37 stopped at the protected 4115.25 shelf. Trades 33 and 38 stayed below 2R and were skipped. The new model matched the entry timing of 34 while missing its intended objective.',
'## 3 · What Colab learned',
'The '+parity.device+' trained a regularized source ranker and two binary models on anonymized numeric features. All '+parity.coefficients+' exported coefficients agreed with the local solver within '+parity.maxError.toExponential(2)+'. All '+parity.identicalRanks+' ranking checks agreed. The comparison checks numerical parity. It does not imply predictive accuracy.',
'Of 123 reviews, '+dev.groups+' supplied competing source choices. The 2022–23 development archive supplied 6,142 pivot tests. Of these, 1,528 held and 4,614 broke. The label compares a one-range rejection with a 0.35-range break over the next 90 minutes, excluding ambiguous paths. This proxy does not directly encode your preferred TP.',
'Two earlier policies generated '+dev.submitted+' simulated fills. The deduplicated set has 42 wins, 111 losses and 22 unresolved examples. Only resolved examples train the outcome model. Related trades can still differ in TP or stop. These examples are simulated, separate from the handwritten journal.');
table(['Test','Rows','Ranking AUC','Use'],[
  ['2022 fit → 2023 obstacle response',examples.length,dec(auc(examples,t=>t.y,t=>trained.obstacle(t.x)),3),'Weak supporting score'],
  ['2022 fit → 2023 outcome',labels.length,dec(auc(labels,t=>t.r>0,t=>trained.result(t.x)),3),'Diagnostic only'],
  ['Frozen entry score → resolved 2015–16 trades',known.length,dec(auc(known,t=>t.r>0,t=>t.score),3),'Intent score, uncalibrated']
]);
p.push('AUC is how often a random positive ranks above a random negative, with half credit for a tie. 0.50 is chance ordering. The mean entry score was '+dec(avg(wins,t=>t.score))+' for wins and '+dec(avg(loss,t=>t.score))+' for losses. Raising this score threshold has no support from these results.',
'The reused 43-day MT5 tick simulation reached '+ticks.netR+'R on '+ticks.n+' resolved trades and '+ticks.unknown+' unresolved, versus '+get('ticks-sources.json').stats.ticks.netR+'R with the new sources alone and −6.10R in round 3. This period informed development.',
'## 4 · Locked transfer test',
'The 2015 and 2016 archive was held back from this scanner until code and models were locked. Other studies have used historical bid data. These years precede training and are a backwards transfer test. Both years start flat. This is historical simulation with paired M1 bid and ask, separate from a forward live test.',
'Use the next opening quote after a closed M1 break. Long exits use bid, short exits use ask. Intraminute touches settle at the threshold. Gaps and ambiguous ordering can leave unresolved observations. R is the initial stop distance. Totals and drawdown exclude unresolved results. The stressed run adds 0.10 to ask throughout. Costs can also change which trades qualify.');
table(['Model','Ask adjustment','Resolved','Won','Lost','Unknown','Net R','Drawdown R'],run.pairs.map(t=>[named[t.name],t.protocol==='adverse'?'+0.10':'0',t.n,t.wins,t.n-t.wins,t.unknown,dec(t.netR),dec(t.drawdownR)]));
table(['Year','Model','Resolved','Wins','Unknown','Net R','Drawdown R'],run.runs.filter(t=>t.protocol==='nextOpen').sort((a,b)=>a.year-b.year).map(t=>[t.year,named[t.name],t.metrics.n,t.metrics.wins,t.metrics.unknown,dec(t.metrics.netR),dec(t.metrics.drawdownR)]));
p.push('All '+run.ledger.length+' fills across four policies and two cost conditions passed the replay assertions. No new entry between 23:30 and 06:00 IST, four per day at most, planned risk up to $50 and a minimum of 2R. The lowest combined planned multiple was '+dec(Math.min(...run.ledger.filter(t=>t.name==='both').map(t=>t.rr)),3)+'R.',
'The combined runs at standard cost rejected '+sum(gates,r=>r.stats.gates.under2)+' quote checks below 2R. In '+sum(gates,r=>r.stats.gates.subset)+' of them, the selector had already passed at least one closer pivot. These are checks, including repeated attempts. Calling the objective the nearest obstacle was misleading.',
'### Did a different target rescue a losing trade?',
'Pair by side and entry minute. Of 37 shared entries, seven changed TP. Six still stopped and one won under both targets. The change added 0.35R on those seven. The different trade sets offset most of that. Trade eligibility, open positions and timing interact, so the unmatched groups cannot isolate a causal effect.');
table(['Comparison','Fills','Wins','Losses','Unknown','Net R'],[
 ['Shared · source only',...stats(same.map(t=>t.priorRun))],['Shared · combined',...stats(same)],['Only source model',...stats(alone)],
 ['Only combined',...stats(combined.filter(t=>!t.priorRun))],['Changed TP · source only',...stats(changed.map(t=>t.priorRun))],['Changed TP · combined',...stats(changed)]]);
table(['Entry · IST','Side','Previous TP','New TP','Previous R','New R','New target'],changed.map(t=>[ist(t.entryTime),t.side,dec(t.priorRun.tp,3),dec(t.tp,3),dec(t.priorRun.r),dec(t.r),t.objective.why]));
p.push('### Where the failures occurred');
table(['Target type','Fills','Wins','Losses','Unknown','Net R'],[...new Set(combined.map(t=>t.objective.why))].map(k=>[k,...stats(combined.filter(t=>t.objective.why===k))]));
p.push('Of 40 stops, 32 failed to reach +1R and 23 failed to reach +0.5R on full minutes before the exit. The final bar is excluded because its high and low cannot be ordered. In '+loss.filter(t=>t.path.adverseClose).length+' cases a bid minute closed through the far edge before the stop, but so did '+wins.filter(t=>t.path.adverseClose).length+' of 12 winners. Automatically exiting on that close needs its own test. Only '+loss.filter(t=>t.path.touchedMajor).length+' losses touched a nearer, still-ahead major bid pivot on completed bars. The evidence points to selection and follow-through as well as target choice.',
'## 5 · Next experiment',
'1. Capture the intended candle and two price edges separately on new, blind reviews. Save the closest rejected candle with a reason. Train within each return, weighting the five ranking misses differently from the nine missing boundaries.',
'2. Keep the original entry rules fixed while collecting both accepted and skipped M1 confirmations. Measure whether the first break follows through, the cost relative to stop distance, and whether the trader would wait for a new pullback. Use only information available by each decision. Keep future paths exclusively in labels.',
'3. Request a structural ranking of nearer and farther pivots before showing outcomes. A broken-level proxy and the trader’s chosen target are different labels. Keep the protected shelf, risk and 2R checks independent.',
'4. Freeze a new comparison on later untouched quotes, with a separate forward paper observation period. Keep these two years for diagnosis from here onward. Require better custom selection, journal matches, skip safety, drawdown and stressed performance before promotion.',
'No language model was fine-tuned. There are only 29 custom annotations, and the simulated outcomes reflect the generating strategies. More synthetic explanations cannot independently establish which zone the trader meant. A future language model could help categorize notes in a separate annotation experiment.',
'### Reproducibility',
'The [experiment plan](../../selection/PLAN.md), [locked inputs](lock.json), [training manifest](manifest.json), [verification](parity.json), [export](gpu.json), [journal](journal.json) and [trade ledger](results.json) remain local. The temporary L4 session was released.',
'Replay signature `'+run.signature+'`');
writeFileSync(file('analysis.md'),p.join('\n\n')+'\n');
console.log(p.filter(s=>s.includes('Ranking AUC'))[0]);

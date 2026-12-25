import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest,file,get,save} from './io.mjs';
import {get as previous} from '../selection/io.mjs';
import {signature,modes} from './lock.mjs';
import {second} from './reserve.mjs';
import {finalLock} from './final-check.mjs';
import {summary} from '../../xau-coach/tape.mjs';
import {compare,stamp} from './compare.mjs';
import {evaluateScores} from './metrics.mjs';

const hashes=[signature(),second(),finalLock()];
const audit=get('cases.json'),journal=get('journal.json'),latest=get('journal-scoped.json');
assert.deepEqual([audit.signature,audit.second,audit.final],hashes);
assert.equal(journal.signature,hashes[0]);assert.equal(latest.signature,hashes[2]);
const gpu=get('gpu.json'),receipt=get('parity.json'),manifest=get('manifest.json');
assert.equal(gpu.digest,manifest.digest);
assert.equal(receipt.sha,digest(readFileSync(file('gpu.json'))));
const cache=new Map();
function run(y,m,stress=0){
  const name='run-'+m+'-'+y+'.json';
  if(!cache.has(name))cache.set(name,get(name));
  const record=cache.get(name);
  const sig=y===2010?hashes[2]:y<=2012||m==='scoped'?hashes[1]:y<=2014?hashes[0]:null;
  assert.equal(record.signature,sig,name);
  const r=record.runs.find(t=>t.stress===stress);
  assert(r&&r.year===y&&r.mode===m);
  assert.deepEqual(summary(r.ledger),r.metrics);
  return r;
}
const title={measure:'R4 baseline',reaction:'M5 only',minute:'M1 only',confidence:'TP veto only',
  combined:'All three vetoes',revised:'Revised',scoped:'Setup-specific'};
const fmt=(v,d=2)=>v==null?'—':Number(v).toFixed(d);
const pct=x=>fmt(x*100,1)+'%';
const table=(labels,rows)=>[labels,labels.map(()=>'---'),...rows].map(c=>'| '+c.join(' | ')+' |').join('\n');
const lines=[],p=(...a)=>lines.push(...a);
const totals=[];
function combined(years,m,stress){
  const records=years.map(y=>run(y,m,stress)),ledger=records.flatMap(r=>r.ledger);
  const gates={};
  for(const r of records)for(const [k,v] of Object.entries(r.stats.gates))gates[k]=(gates[k]||0)+v;
  return {years,m,stress,...summary(ledger),gates};
}
function performance(years,policies,split=true){
  const periods=split&&years.length>1?[...years.map(y=>[y]),years]:[years];
  const rows=[];
  for(const dates of periods)for(const m of policies){
    const base=combined(dates,m,0),wide=combined(dates,m,.1);
    totals.push(base,wide);
    rows.push([dates.join('–'),title[m],base.gates.screened,base.n+base.unknown,base.wins+'/'+base.n,base.unknown,
      fmt(base.netR),fmt(base.drawdownR),fmt(base.usd),wide.wins+'/'+wide.n,wide.unknown,fmt(wide.netR),fmt(wide.drawdownR)]);
  }
  return table(['Year','Policy','M5 checks','Fills','W/resolved','Unknown¹','Net R','DD R','USD','Stress W/n','Unknown¹','Stress R','DD R'],rows);
}
const list=audit.cases,loss=list.filter(t=>t.group==='early'),win=list.filter(t=>t.group==='winner');
const source=previous('results.json').ledger.filter(t=>t.name==='both'&&t.protocol==='nextOpen'&&[2015,2016].includes(t.year));
assert.deepEqual([source.length,loss.length,win.length,list.length],[64,32,12,52]);
const original=summary(source);
const count=(a,f)=>a.filter(f).length;
const checks=[
 ['Original signal close moved less than one spread past the reference',t=>t.gain<t.spread],
 ['At the next bid the break was no larger than the spread',t=>!t.liveClear],
 ['M1 close was behind the M5 close in the intended direction',t=>t.trend<0],
 ['M5 extreme occurred in the final minute',t=>t.afterTip===0],
 ['Both learned M5 and M1 scores cleared their cutoffs',t=>t.read.pass&&t.breakout.modelPass],
 ['All four reclaim checks passed at the original quote',t=>t.breakout.reclaim],
 ['After entry · bid closed through the far edge',t=>t.adverseClose],
 ['After entry · this happened within 15 minutes',t=>t.adverseClose&&t.adverseClose-t.time<=900],
 ['Latest replay · same minute and side',t=>t.current.exact],
 ['Latest replay · same source and M5 return at another time',t=>!t.current.exact&&t.current.repeat]
];
p('# Tickspire · XAUUSD rejection and entry audit',
  '**Decision — keep the current paper bot unchanged.** The newly trained scores did not consistently separate successful trades from losses. The final version improved the 43-day tick replay in R, missed nine of 14 eligible journal entries and lagged the baseline on the final cost stress.',
  '[Iteration scorecard](progress.md) · [Open the 52-case candle review](entry-review.html) · [Local L4 model](gpu.json) · [Notebook](Tickspire-confirmation-'+manifest.digest.slice(0,10)+'.ipynb) · [Machine-readable results](results.json)',
  'The baseline here is the previous round 4 research scanner that produced the 32 losses. All comparisons are historical simulations. Tickspire’s installed paper bot, journal and broker settings were left alone.',
  '## What the 32 stops teach',
  'The 2015–16 baseline reproduced all 64 fills. Twelve reached their targets, 40 stopped out and 12 had an unresolved path. Of the 40 stops, eight first moved at least +1R. The other 32 never moved +1R, even using the most favorable extreme of the exit minute. With the original stop and entry, no target of 2R or higher could have saved any of those 32 trades.',
  table(['Observed condition','32 early losses','12 wins'],checks.map(([s,f])=>[s,count(loss,f),count(win,f)])),
  'The close and next bid are separate observations. A larger breakout alone would have discarded nine winners. A close through the far edge after entry was common among losses but happened on six winners too. These later closes are diagnostic only. Using them to decide the original entry would leak the future.',
  '**L05 and W09 show the trade-off.** L05 passed both scores and all four reclaim checks. Its M1 close beat the previous extreme by 0.368 against a 0.282 spread, yet it never cleared the wider recent M1 swing and made 0.00R of favorable progress on complete minutes. W09 cleared the reference by just 0.050 against a 0.331 spread and later crossed the far edge. It still hit its target. The final filter accepted L05 and missed W09.',
  '**L07 shows the cost of waiting.** The first score was weak. Waiting for a new M1 pair delayed the long until 08:14 IST. That entry also stopped out. L09, L17 and L29 lost their M1 references when the preceding minute closed beyond the far edge. Their old triggers could no longer count.',
  'In the setup-specific version, 22 early losses repeated in the same minute and one moved to another minute and still lost. Three lacked the extra M1 evidence, three lost the reference, and three remained blocked by an earlier structural veto inherited from R4. Of 12 winners, nine repeated, one entered later at a lower R and two disappeared. A missing fill alone is no proof of a saved loss. The complete ledger includes new trades.',
  '## How the policy changed',
  '1. The baseline used the M5 intent score as confidence. The L4 model learned separate scores for the M5 response, M1 follow-through and reaching the structural target. The first version gave each a veto.',
  '2. The revised rule made the TP estimate advisory. A weak M1 break required a hold of the far edge, a close beyond the near edge, progress beyond the M5 close and a next-bid break larger than the spread. Otherwise it waited for a new reference and another closed M1 break. The learned M5 veto still affected an entire side.',
  '3. The final rule limits a weak learned M5 score to this setup. If either learned score is weak, the four reclaim conditions must all hold. The normal R4 structural rejection rules remain. Every version still requires a strict M1 close through the previous extreme and quote revalidation.',
  'All versions use five closed minutes for M5, followed by at least two new closed M1 bars. Entries use the next available minute open, ask for longs and bid for shorts. The stop and objective are checked again at the quote. The minimum stays 2R, the planned risk cap is $50 at 0.06 lots and entries run from 06:00 to before 23:30 IST with four per day. Over-limit risk needs a pullback and fresh confirmation.',
  '## Three sequential historical checks',
  'Each table uses the policy frozen before opening that period. These are older years withheld from this confirmation study. Other research may have seen historical bids. They cannot establish future performance. Rows from different experiments must stay separate.',
  '¹ Unknown means unverified, including interrupted or ambiguous paths. Only resolved trades contribute to wins, R, peak-to-trough drawdown (DD) and simulated USD. The stress run adds 0.10 to the ask and reruns every decision. Each year starts flat. Pooled figures use the unrounded ledger in time order. The M5 count measures screened tests.',
  '### 2013–14 · first experiment',
  performance([2013,2014],modes),
  'The combined filter improved the pooled result but lost more than the baseline in 2014. Making TP confidence a veto erased all five previously matched journal entries.',
  '### 2011–12 · revised confirmation',
  performance([2011,2012],['measure','revised']),
  'In 2011 the revision dropped ten of the twelve original winners at their original time. Four were directly rejected by M5, three were blocked by an earlier veto, one lost its reference and two moved to a different time. The removed group, including stopped trades, had earned +12.19R. The new fills returned −2.62R.',
  '### 2010 · final setup-specific correction',
  performance([2010],['measure','revised','scoped']),
  'The latest model gained 0.17R versus R4 at the recorded spread but made fewer simulated dollars. It lagged by 1.17R with the wider ask. There were only 12 resolved trades in each normal-cost sample and seven unresolved cases. No parameters were adjusted after this check.');
const scores=[[2013,2014],[2011,2012],[2010],[2010,2011,2012,2013,2014],[2024],[2011],[2012]].map(years=>{
  const ledger=years.flatMap(y=>run(y,'measure').ledger);
  return {years,...evaluateScores(ledger,gpu.heads.confidence.rate)};
});
const journals=[...journal.stats,latest.stats.find(t=>t.name==='scoped')];
const dev=[
  ['2015–16','measure',original],
  ...['combined','revised','scoped'].map(m=>['2015–16',m,combined([2015,2016],m,0)]),
  ...['measure','revised','scoped'].map(m=>['2024',m,run(2024,m).metrics]),
  ['2011–12 · reused','scoped',combined([2011,2012],'scoped',0)],
  ...['measure','combined','revised','scoped'].map(m=>['43 days · MT5',m,get('ticks-'+m+'.json').metrics])
];
p('## Did confidence improve?',
  'The scores below use the same completed R4 entries at the original spread. AUC is how often a winner outranks a loss, giving half credit for ties. A value near 0.5 indicates little separation. The M5 and M1 scores predict shorter moves. Their columns show their association with the final result. Brier is the mean squared probability error for the TP estimate, where lower is better. The constant benchmark predicts the training rate of 54/258 for every trade.',
  table(['Year','Closed','Won','Mean TP score','Old AUC','M5 AUC','M1 AUC','TP AUC','Brier','Constant'],scores.map(t=>[
    t.years.length>2?'2010–14 pooled':t.years.join('–'),t.n,pct(t.winRate),pct(t.mean),...[t.old,t.reaction,t.breakout,t.confidence,t.brier,t.constant].map(n=>fmt(n,4))])),
  'The 2010–14 pooled row is descriptive across the three tests, without double counting. The TP estimate was weaker than the constant benchmark overall. M1 ordering varied from 0.361 in 2011 to 0.740 in 2012. The three scores are research measurements. None is a reliable probability of a profitable trade.',
  '## Journal fidelity',
  table(['Policy','Opened / 14','Matched entry / 14','Target / 14','Skip violations / 7'],
    journals.map(t=>[title[t.name],t.opens,t.match,t.tp,t.bad])),
  'Matching requires the original source and side, the journal’s zone and contact criteria including 90% interval overlap, the taught trigger time and a simulated fill. A TP match separately compares the M5 objective within 0.50 of the journal price. Only three examples matched both entry and target. The TP veto penalized distance most strongly on cases 05, 16, 22 and 34, all above 5R.',
  table(['Case','Correct origin and boundary','Matched entry','Matched TP','Latest decision'],latest.rows.filter(t=>t.eligible).map(t=>{
    const r=t.scoped;
    return [t.id,r.correct?'Yes':'No',r.matchedEntry?'Yes':'No',r.matchedTarget?'Yes':'No',
      (r.opened&&!r.matchedEntry?'Other fill in window. ':'')+r.why];
  })),
  '## Development evidence',
  table(['Window','Policy','W/resolved','Unknown','Net R','Drawdown R','Simulated USD'],dev.map(([year,m,r])=>
    [year,title[m],r.wins+'/'+r.n,r.unknown,fmt(r.netR),fmt(r.drawdownR),fmt(r.usd)])),
  'The earlier 2015–16 test is now part of training. The 2024 check, later runs on 2011–12, and the MT5 replay are development evidence. That quote tape included 21,660,325 updates with a two-second execution delay. The final version improved R and drawdown on this tape while earning fewer simulated dollars. R and dollars can move differently because the size is fixed and stop distances vary.',
  '## What the model learned from',
  table(['Question','Rows','Positive','Cutoff / 100','Use in final policy'],Object.entries(manifest.counts).map(([k,[n,positive]],i)=>[
    ['M5 · one median range in the next 45 minutes','M1 · +1R before −1R within 360 minutes','TP before SL at actual R4 objective'][i],
    n,positive,fmt(gpu.heads[k].cut*100),['Require additional evidence if weak','Require additional evidence if weak','Advisory only'][i]])),
  'Three regularized logistic models were fitted with grouped validation by year on 2015–20 and 2022–23. Training standardization was calculated inside each fold. Calibration and cutoff selection used the validation predictions. They are development choices. The final weights used all eight years. M5 measurements include recovery, wick, approach, position inside the band, timing of the extreme and late giveback. M1 measurements include break size, spread, recent swing, sustained progress and quote drift.',
  'M1 includes one eligible hypothetical break per 90-minute block without a prior R4 fill in that block. Those examples can include insufficient reward. They only teach short-term direction. TP training is restricted to resolved simulated R4 fills. Of the 32 losses, 31 supplied M1 labels. L07 remained unresolved at 360 minutes. All 32 contributed to the TP score. Time gaps, ambiguous races and incomplete horizons without a result were left unlabeled. No trade ID, exact timestamp, future candle, journal text or reported reason for loss was a model input.',
  'Colab ran on '+receipt.device+'. The exported weights matched the supplied SHA-256 hash, and '+receipt.numeric+' numeric fields agreed with the local fit within '+receipt.maxError.toExponential(3)+'. Colab displayed an autosave conflict. The local notebook contains the training code and inputs. The verified results are saved separately. The temporary runtime was released.',
  'Source · [Pinned archive of XAUUSD minute bars]('+get('archive.json').source+'/tree/'+get('archive.json').commit+'). The simulation uses bid bars for structure, executable bid for long exits and ask for short exits. It makes no assumption about which extreme occurred first within a minute.',
  '## Where the next experiment should focus',
  'Four journal cases fail the boundary or contact check and three choose a different origin. Cases 33 and 38 offer 1.899R and 1.709R at the available quote. Preserve those skips. Collect paired labels on the decision bar for the intended source, the rejected competing source, and whether an immediate reclaim or a second test was wanted. Include attractive failures and skipped setups. Compare against the same baseline on a future paper stream before allowing new scores to control entries.',
  '## Individual reviews',
  'Times are IST. Best R uses complete minutes preceding the exit bar. The last column compares against a free-running simulation. Same fill means the same side, minute and executable price. A later fill requires the same side, original source and M5 return. The full viewer also shows the earlier revision and its source changes.');
for(const [group,heading] of [['early','32 losses below +1R'],['winner','12 original winners'],['late','8 later stops']]){
  p('### '+heading,table(['ID','IST','Side and zone','Old R','Best R','M5 / M1 / TP','Latest replay'],list.filter(t=>t.group===group).map(t=>
    [t.id,stamp(t.time),t.side+' '+fmt(t.low,3)+'–'+fmt(t.high,3),fmt(t.r),fmt(t.best),
      [t.read,t.breakout,t.target].map(e=>fmt(e.score*100,2)).join(' / '),t.current.disposition])));
}
const pairs=[];
for(const y of [2011,2012])for(const m of ['revised','scoped']){
  const trace=get((m==='scoped'?'scoped-trace-':'trace-')+y+'.json');
  assert.equal(trace.lock,hashes[m==='scoped'?2:1]);
  const initial=run(y,'measure').ledger,after=run(y,m).ledger;
  const shared=t=>initial.some(a=>a.entryTime===t.entryTime&&a.side===t.side);
  const paired=initial.map(t=>({...compare(t,trace,after),time:t.entryTime,r:t.r,side:t.side}));
  const removed=summary(initial.filter((_,i)=>!paired[i].exact)),added=summary(after.filter(t=>!shared(t)));
  pairs.push({year:y,mode:m,paired,removed,added});
}
p('## Trace of the 2011–12 change',
  'The quoted amounts below refer to unmatched entry minutes. A different fill on the same return counts on both sides. The final policy was developed after seeing the earlier results here.',
  table(['Year','Policy','Removed W/n','Removed R','New W/n','New R'],pairs.map(t=>[t.year,title[t.mode],t.removed.wins+'/'+t.removed.n,fmt(t.removed.netR),t.added.wins+'/'+t.added.n,fmt(t.added.netR)])),
  'Model SHA-256 · '+receipt.sha,
  'Experiment locks in order · '+hashes.join(' · '));
save('results.json',{hashes,manifest,receipt,totals,scores,journals,dev,pairs,promoted:false});
writeFileSync(file('analysis.md'),lines.join('\n\n')+'\n');
console.log('Verified',cache.size,'run files.',scores[3]);

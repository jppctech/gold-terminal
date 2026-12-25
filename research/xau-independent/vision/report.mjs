import {get} from './io.mjs';
import {get as r6} from '../competition/io.mjs';
import {writeFileSync} from 'node:fs';
import {stamp} from '../../xau-coach/tape.mjs';
import assert from 'node:assert/strict';
const runs=get('comparison.json'),extra=get('check-extra.json'),speed=get('portable.json');
const months=get('historical-stress.json');
const {meta}=get('manifest.json');
const rows=Object.entries(runs).filter(([key])=>!key.endsWith('-base'));
const name={R6:'R6 baseline','4B-tuned':'R7 4B LoRA','2B-tuned':'R7 2B student',numeric:'R7 numeric','4B-centered':'R7.1 4B corrected','2B-centered':'R7.1 2B corrected'};
const p=(a,b)=>100*a/b;
const pct=(a,b=30)=>p(a,b).toFixed(1)+'%';
const delta=(a,b)=>((a>0?'+':'')+p(a,b).toFixed(1))+' pp';
const base=runs.R6,keys=rows.map(([k])=>k);
const brief=(k,v)=>'| '+[name[k],v.all.rawStrict,v.all.strict+'/30',delta(v.all.strict-base.all.strict,30),v.all.source,v.custom.strict+'/'+v.custom.n,v.all.changed,
  v.journal.matchedEntry+'/14',v.journal.bad+'/7',v.metrics.n,v.metrics.unknown,v.metrics.netR+'R'].join(' | ')+' |';
const snapshot=get('bench-R6.json');
const direct=get('direct.json'),causes=get('diagnosis.json').summary;
const follow=get('entry-study.json'),events=get('carry-history.json').ledger;
assert(direct.unchangedMarket&&direct.unchangedJournal);
assert(rows.slice(1).every(([,r])=>r.all.changed===0));
const counts=Object.entries(causes).filter(([cause])=>cause!=='Matched').map(([cause,ids])=>'| '+cause+' | '+ids.length+' | '+ids.join(', ')+' |').join('\n');
const total=k=>months.reduce((sum,m)=>sum+m[k].netR,0);
const deltas=[];
for(const month of months){
  const prior=r6('market-'+month.month+'.json').runs.find(r=>r.mode==='R6'&&r.feed==='ticks').ledger;
  for(const entry of prior){
    const next=month.ledger.find(x=>x.entryTime===entry.entryTime);
    if(!next||entry.r!==next.r)deltas.push([stamp(entry.entryTime),entry.side+' '+entry.entry,entry.r?.toFixed(3),next?next.r?.toFixed(3):'Skipped',
      next?'SL '+entry.sl+' → '+next.sl:'No corresponding entry']);
  }
  assert(month.ledger.every(r=>prior.some(x=>x.entryTime===r.entryTime)));
}
const first=events.filter(e=>e.signal.minute===1).length;
const both=events.filter(e=>e.signal.rolling).length;
assert.equal(first+both+follow.different.length,events.length);
const confirmed=follow.studies.filter((s,i)=>events[i].signal.minute>1&&s.normal.rr>=2&&!['over risk','under 2R'].includes(s.normal.status));
const stressChanges=deltas.map(a=>'| '+a.join(' | ')+' |').join('\n');
const october=snapshot.market.ledger.map(t=>'| '+[stamp(t.entryTime),t.side+' '+t.entry,t.sl,t.tp,t.r.toFixed(3)+'R',t.review].join(' | ')+' |').join('\n');
const caseRows=follow.different.map(s=>'| '+[s.at,s.minute,s.observed,s.decision].join(' | ')+' |').join('\n');
const top=rows.reduce((a,b)=>a[1].all.strict>=b[1].all.strict?a:b);
const diag=n=>get(n+'-proxy.json').stats;
const m1=diag('m1'),m5=diag('m5');
function stage(size){
  const d=get(size+'-result.json'),c=get(size+'-answer-cpu.json'),v=get(size+'-local.json');
  const fit=meta.map((r,i)=>r.role==='fit'?i:-1).filter(i=>i>=0);
  const answers=fit.map(i=>d.letters[d.tuned[i].indexOf(Math.max(...d.tuned[i]))]);
  return '| '+[size+'B',d.dtype.replace('torch.',''),d.peakGiB.toFixed(2),d.direct.toFixed(4),v.rows,v.disagreement,
    d.letters.split('').map(k=>answers.filter(s=>s===k).length).join(' / '),c.votes.join(' / '),extra[size].rehearsal43+'/4',extra[size].rehearsal44+'/4'].join(' | ')+' |';
}
const report=`# R7 and R7.1 · Tickspire chart selection

**Research only. No promotion.** R6 matched ${base.all.strict} of 30 later drawings. The best strict count across the frozen comparison was ${top[1].all.strict}/30. Only ${base.all.available} drawings had a qualifying match in the displayed shortlist. Even perfect ranking within that list could reach only ${pct(base.all.available)} on these examples. The original full pool contained ${r6('review.json').stats.later.available} matching zones. A model restricted to four choices cannot recover a missing zone.

[Compare all 30 drawings](./zone-comparison.html) · [Zone data](./zone-attribution.csv) · [October trades](./october-replay.csv) · [Replay Trades 43–44](../../xau-trade-journal/43-44-review.html) · [Review the 52 earlier examples](./studies.html) · [Journal](../../xau-trade-journal/README.md) · [Training plan](./PLAN.md) · [Reproduction guide](./README.md) · [Correction](./CENTERED.md)

## Why 18 zones were missed

| First point of failure | Cases | Drawing IDs |
| --- | ---: | --- |
${counts}

Only five misses could have been corrected by choosing another of the four displayed alternatives. A sixth was ranked fifth. For the other twelve, the right proposal never became eligible. In Z060 the model selected the right candle and narrowed the band to 5006.09–5012.05, giving 79.6% overlap. The correct width placed second. In Z117 the 15:50 base lacked a qualifying boundary, and the bot chose the 16:40 candle. The [interactive comparison](./zone-comparison.html) starts with these two custom cases.

## Same cases at each step

| Model | Raw strict | Gated strict | Change vs R6 | Source | Custom | Switched | Timed entry | False opens | Closed | Unknown | Oct net |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${rows.map(([k,v])=>brief(k,v)).join('\n')}

A strict match requires the same side, exact source candle and at least 90% price intersection over union. Raw strict counts direct token choices. N, invalid letters or a preference below 0.65 preserve the baseline in the gated column. Switched counts changes on the 30 screens. Percentage points compare the identical later sample against R6. The preference describes the shortlist. It has no profit calibration. The 14 eligible trades require the correct zone and signal clock and an accepted quote. The seven negative controls must stay closed.

The untuned frozen 4B and 2B token rows directly matched ${runs['4B-base'].all.rawStrict}/30 and ${runs['2B-base'].all.rawStrict}/30. The raw change for LoRA was ${delta(runs['4B-tuned'].all.rawStrict-runs['4B-base'].all.rawStrict,30)} for 4B and ${delta(runs['2B-tuned'].all.rawStrict-runs['2B-base'].all.rawStrict,30)} for 2B. Centering changed raw matches by ${delta(runs['4B-centered'].all.rawStrict-runs['4B-tuned'].all.rawStrict,30)} and ${delta(runs['2B-centered'].all.rawStrict-runs['2B-tuned'].all.rawStrict,30)} respectively. R6's separate 59/123 result used held-month folds. Its population differs from this comparison.

The four trained visual selectors deferred on all 30 screens. The numerical selector deferred on 28 and agreed with the existing selection on the other two. All five final scores came entirely from choices R6 already made. On the same 30 cases, the earlier R4 selector had ${r6('review.json').stats.later.r4.match}/30, so the change from R4 to R6 was ${delta(base.all.strict-r6('review.json').stats.later.r4.match,30)}. R7 added zero. Scores measure imitation of the reviewed zones.

## Data and execution

The 93 earlier reviews yielded 368 views by rotating options. Review answers for the later period and journal execution labels stayed local. Colab received normalized candle and candidate arrays, fitting labels and unlabeled test requests. The separate two-case update used the overlapping-band labels only. The 30 later reviews and the journal have been used in older iterations. They test transfer to R7. The eight October 1–12, 2026 files provided a separate historical check with ${snapshot.market.stats.ticks.toLocaleString('en-US')} quote records. Their candle prefixes ran through the frozen baseline to prepare inference inputs. They precede many journal examples, so this is historical replay with no prospective return claim. No candidate sees a later candle. The replay retained R5c confirmation, R6 targets and stops, a 2R minimum and capped risk. New entries are allowed from 06:00 until just before 23:30 IST. The historical market replay applied a two-second delay. Journal checks kept the earlier R6 convention of verifying a fresh bid update and using the following quote. A previously unencountered input retains R6. The simulation records interruptions as unknown.

| Model | Journal cache misses | Market cache misses | Market changes | Winners | Drawdown |
| --- | ---: | ---: | ---: | ---: | ---: |
${rows.map(([k,v])=>'| '+[name[k],v.journal.cache.missing+'/'+v.journal.cache.requests,v.cache.missing+'/'+v.cache.requests,v.cache.changed,v.metrics.wins,v.metrics.drawdownR+'R'].join(' | ')+' |').join('\n')}

Five journal requests occurred outside the recorded input set. The journal preparation ended at the test candle, while the replay continued through the confirmation window. The numeric replay also produced one uncached market request. A second local pass ran the portable selector on all ${direct.journalRequests.requests} journal and ${direct.marketRequests.requests} market requests. It changed one additional journal choice. The final journal decisions and October trade records stayed identical. The visual model checks retain R6 on missing states.

### October trade audit

All six policies produced the same three historical simulations. Repeated rows in the [per-model export](./october-replay.csv) refer to the same underlying trades. The initial simulated stop distance defines 1R. The observed bid or ask determines the exit price.

| Entry IST | Simulation | SL | TP | Result | Observed quote path |
| --- | --- | ---: | ---: | ---: | --- |
${october}

The first loss moved favorably by more than 1R before reversing. The other barely moved favorably. The winning short came close to its stop. These paths alone give little support for changing stops or entry timing.

### Additional historical stress on the portable student

These months have already been reviewed under R6. They add diagnostic coverage only. The local student executes directly on every eligible contested pool with enough history.

| Month | Sessions | Baseline R | Student R | Changed | Student closed | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${months.map(r=>'| '+[r.month,r.days,r.prior.netR,r.after.netR,r.stats.replaced,r.after.n,r.after.unknown].join(' | ')+' |').join('\n')}

Across 66 previously studied days, the sum of rounded monthly returns changed from ${total('prior').toFixed(2)}R to ${total('after').toFixed(2)}R. There were ${months.reduce((s,m)=>s+m.stats.replaced,0)} selection changes. Only two altered realized outcomes. A single skipped losing short accounted for nearly the entire improvement. Both totals remained negative.

| Entry IST | Original | R6 result in R | Student result in R | Difference |
| --- | --- | ---: | ---: | --- |
${stressChanges}

## Verification

| Model | Precision | GPU GiB | Adapter error | Rows | CPU disagreements | LoRA votes A/B/C/D/N | Corrected votes | 43 fit | 44 fit |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |
${stage('4')}
${stage('2')}

A T4 ran both pinned Qwen3.5 models in Colab. The saved adapters depend on the base checkpoints listed in the [reproduction guide](./README.md). The seven files matched their [Colab digests](./colab-sha256.txt). A low-rank update changed only the final language MLP projection. The cached implementation was compared against an actual forward pass on the first six examples. CPU verification recomputed the five logits from the saved activations and the exported matrices for all 472 rows. It did not rerun the full image encoder locally. The follow-up fitted a centered rank-five update on the answer rows and validated it independently on CPU and GPU. Replaying the saved answer weights on the CPU also reproduced every choice for both models. The numerical model took ${speed.medianMs.toFixed(3)} ms median and ${speed.p95Ms.toFixed(3)} ms at p95 for a local ranking call over ${speed.samples} samples. This timing excludes feature collection, rendering, data transport and trade execution.

The auxiliary M5 price-direction score had Brier loss ${m5.brier.toFixed(4)} versus constant ${m5.constant.toFixed(4)}. M1 had ${m1.brier.toFixed(4)} versus ${m1.constant.toFixed(4)}. Lower is better. These proxy tasks are independent of the zone labels. Neither score controls trading. The M5 sample was balanced retrospectively, so its frequencies cannot estimate live prevalence.

## The two new examples

R6 offered zero contacts at the 08:50 recovery and 14:10 rejection. An isolated scan using 432 observed bars retained the prior Friday 22:50–23:00 demand base. The resulting 3644.28–3647.31 interval overlapped the original 3644.20–3647.15 by 92.28%. The drawing leaves the exact origin candle unconfirmed. Preserve the original zone across the undercut. Trade 44 could trigger below it on a closed minute above the rejection high. The specific reference is inferred from the chart. The reported trade has no independently verified fill time.

The first delayed bid of 3643.19 failed the 3643.27 reference. The next green close was 3643.48, and the delayed ask was 3643.87. That quote offered 2.68R under the original plan. Waiting for the rolling break instead left only 1.17R at the signal close. A later chart edit moved the target from 3654.39 to 3654.29.

The final two columns in the verification table are rehearsal counts over rotations of the same two examples after a separate fit. The two extra examples teach which zone to select. Neither an execution price nor the outcome is a label. The model does not learn a new trigger from this step. The numerical rehearsal used 12 journal scenarios with a sufficiently overlapping generated band out of 43 available positive scenarios. It ranked the overlapping zone first on both new examples after fitting. This is a training diagnostic. In contrast, each vision model changed its choice as the same four options rotated. Neither produced a stable match on either trade.

In a separate retrospective scan, the early trigger occurred 35 times. Within one hour, 11 reached the old band’s upper edge first, 17 revisited the rejection low first, and 7 remained unresolved. The additional delayed-quote screen excluded one ambiguous origin, nine without usable tape, four stale or late quotes, seven over risk and three under 2R. The remaining 11 isolated hypothetical entries had six stops and five unresolved paths at one hour. None reached its structural target within that period. Each event was tested separately. The original screen stopped before the fifth minute and included first-minute triggers as a diagnostic.

**Which events resemble Trade 44?** Remove the ${first} first-minute signals because the journal normally reserves that bar as a reference. Among the remaining signals, ${both} also cleared the previous M1 high, leaving just ${follow.different.length} that uniquely illustrate the alternative comparator. Across all signals after minute one, ${confirmed.length} passed the quote and risk checks. Of these, ${confirmed.filter(e=>e.normal.status==='stop').length} hit their stop and ${confirmed.filter(e=>e.normal.status.startsWith('unresolved')).length} remained unresolved.

| M5 rejection IST | Fresh minute | First level reached | Quote screen |
| --- | ---: | --- | --- |
${caseRows}

In a separate retry check, ${follow.follow.filter(s=>s.result==='no fresh confirmation').length} of the four rejected prices never produced another qualifying close by minute five. The other close failed quote validation again. The observation in Trade 44 warrants retaining that scenario for study. Evidence for automatic entry remains insufficient.

## Next experiment

Expand and label the candidate generator first. Include previously broken zones and bases from earlier sessions, recording why each stays valid or expires. Record which alternatives the trader rejected and which high or low the confirming candle had to clear. Keep the two signals separate, require fresh quote validation and compare with frozen R6 on genuinely future paper days. Leave the installed bot unchanged.
`;
writeFileSync(new URL('RESULTS.md',import.meta.url),report);
const ledger=['model,side,entry_IST,entry,sl,tp,planned_R,result,realized_R'];
for(const [k,v] of rows){
  const data=get('bench-'+k+'.json');
  for(const t of data.market?.ledger??data.ledger){
    ledger.push([k,t.side,stamp(t.entryTime),t.entry,t.sl,t.tp,t.rr.toFixed(3),t.result,Number.isFinite(t.r)?t.r.toFixed(3):''].join(','));
  }
}
writeFileSync(new URL('october-replay.csv',import.meta.url),ledger.join('\n')+'\n');
const reportRows=rows.map(([key,v])=>[key,get('bench-'+key+'.json').rows]);
const lines=['case,custom,available,baseline_hit,'+keys.map(k=>k+'_hit,'+k+'_changed').join(',')];
for(let i=0;i<30;i++){
  const r=reportRows[0][1][i];
  assert(reportRows.every(([,x])=>x[i].id===r.id));
  lines.push([r.id,r.custom,r.available,r.strict,...reportRows.flatMap(([,x])=>[x[i].strict,x[i].changed])].join(','));
}
writeFileSync(new URL('later-reviews.csv',import.meta.url),lines.join('\n')+'\n');

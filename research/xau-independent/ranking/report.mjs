// Build a local, reproducible audit from frozen comparisons and outcomes.
import {read,save,prior,path,kept,hash} from './io.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const eval3=read('evaluation-gpu.json'),audit=read('audit.json'),parity=read('parity.json');
const journal=read('journal.json'),ticks=read('regression.json').runs[0],contest=read('contest-check.json');
const sim=read('results.json'),extra=read('contest-results.json');
const funnel=read('funnel.json'),ranked=read('contest-funnel.json');
const labels=kept(),old=audit.rows,cv=eval3.cv;
const by=(a,id)=>a.find(t=>t.id===id);
const pct=x=>(100*x).toFixed(1)+'%';
const num=x=>x.toFixed(2);
const time=t=>new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const price=z=>z?num(z.low)+'–'+num(z.high):'—';
const full=z=>z?time(z.source)+' '+z.side+' '+price(z):'—';
const name={current:'Tickspire paper',independent:'Independent',custom:'R2 broad',specialist:'R2 custom only',
  ranking:'R3 custom only',broad:'R3 broad',contest:'R3 + competing sources'};
const link=id=>'['+id+'](http://127.0.0.1:47831/#'+id+')';
const md=[];
const p=v=>md.push(v+'\n');
function table(title,rows){
  const row=values=>'| '+values.map(v=>String(v).replaceAll('|','/').replaceAll('\n',' ')).join(' | ')+' |';
  p([row(title),row(title.map(()=>'---')),...rows.map(row)].join('\n'));
}
const each=[];
for(const t of cv){
  const a=by(old,t.id),f=by(funnel.rows,t.id),g=by(ranked.rows,t.id);
  const picked=t.options[0].zone;
  each.push({id:t.id,custom:t.shape==='Custom',moved:!!t.shift,priority:t.priority,
    correct:t.first,previous:a.rank===1,sourceOK:t.source,reviewIoU:t.iou,oldRank:a.rank,rank:t.rank,
    option:t.selected,matchingOption:t.desired,old:a.winner,submitted:a.chosen,proposed:picked,
    earliest:a.available,immediate:a.immediate,seedHit:f.atSeed,returnTime:f.anchor,scanner:f.scanner,contest:g.scanner});
}
const stats=eval3.stats;
const won=each.filter(x=>x.correct&&!x.previous),lost=each.filter(x=>!x.correct&&x.previous);
assert.equal(won.length-lost.length,stats.all.first-stats.all.old);
assert.equal(sim.digest,hash(JSON.stringify(read('lock.json'))));
assert.equal(extra.digest,hash(JSON.stringify(read('contest-lock.json'))));
const review=each.filter(t=>t.custom),late=each.filter(t=>!t.immediate);
const falseSource=each.filter(x=>!x.sourceOK).length;
const standard=sim.runs.filter(t=>t.name==='ranking'&&t.protocol==='nextOpen'&&t.period!=='both');
const total=fn=>standard.reduce((s,o)=>s+fn(o.stats),0);
const declined=total(v=>Object.entries(v.skipped).reduce((n,[k,c])=>n+(k.includes('Nearest opposing')?c:0),0));
const orders=total(v=>v.orders);
const subset=k=>sim.ledger.filter(t=>t.name===k&&t.protocol==='nextOpen');
const same=subset('ranking').filter(t=>subset('specialist').some(b=>b.entryTime===t.entryTime&&b.side===t.side));
const newTrades=subset('ranking').filter(t=>t.variant?.startsWith('ranking-3'));
const direct=each.filter(t=>t.correct&&t.moved);
const missing=each.filter(t=>!t.correct);
p('# Tickspire · XAUUSD zone ranking review');
p('**Decision • Keep the existing paper bot.** The review tool improved, especially for custom bands. The new rankings did not improve end-to-end journal matching or give robust trading results. No broker orders or paper-policy changes.');
p('[Compare all custom drawings](http://127.0.0.1:47831/#custom) · [14 review misses](http://127.0.0.1:47831/#misses) · [23 scanner misses](http://127.0.0.1:47831/#scanner) · [L4 notebook](https://colab.research.google.com/drive/1y5u5XAj6-gpVC09B7WBYzHw66w35_iXS)');
p('In the local editor the purple zone is your saved selection. The orange outline shows the comparison you choose. The scanner option shows an unassisted M5 selection at the return. Use the project launcher review-zones.cmd if the server is offline. All chart times below are IST.');
p('## Why 123 possible drawings became 72 first picks');
p('The review generator started from a proposed candle, direction and return time. It produced '+Math.min(...old.map(t=>t.n))+'–'+Math.max(...old.map(t=>t.n))+' possible zones per chart, with a median of '+audit.stats.all.medianPool+'. A search using your saved answer could find all 123 somewhere in that set. Round 2 chose the wrong origin on 27, the wrong group of widths at the right origin on 23, and the wrong edge within the right group on one. Splitting the score among several close wick options penalized custom shapes.');
p('Round 3 scores individual widths, shares a training vote across acceptable overlapping drawings, and gives more weight to custom examples. The prior model helps preserve simpler widths. The new features compare local candle size, the wick versus the body, nearby tip and close agreement, paired candles and later confirmed extremes. Shape preferences were designed after studying these labels. The results below are development diagnostics with the review month excluded from each fit. Only the separate quote replays used untouched time periods.');
table(['Cohort','Cases','R2 first','R3 first','R2 displayed','R3 displayed','R3 right source','R3 first given correct source'],
  Object.entries({All:stats.all,'Full candle':stats.full,Wick:stats.wick,Custom:stats.custom,'Kept priority':stats.priority,
    'Moved source':stats.shifted,'Train 2025, score 2026':stats.forward,'Train first 100, score priority':stats.original})
    .map(([k,v])=>[k,v.n,v.old,v.first,v.old3,v.three,v.src,v.known]));
p('Require identical M5 source, direction and at least 90% price intersection over union. Of 124 decisions, one rejected drawing is excluded. A skip can still teach geometry. Accepting the second permitted answer for Z114 would raise 85 to 86. The displayed list reserves space for another source and a different width. Strict raw positions 1–3 match '+old.filter(t=>t.rank<=3).length+' → '+cv.filter(t=>t.rank<=3).length+' overall and '+old.filter(t=>t.rank<=3&&t.shape==='Custom').length+' → '+cv.filter(t=>t.rank<=3&&t.shape==='Custom').length+' custom.');
p('Custom median rank moved from 8 to 1. The new first choice gained '+won.length+' and lost '+lost.length+' cases. Regressions were '+lost.map(x=>link(x.id)).join(' and ')+'. Of the '+missing.length+' remaining review misses, '+falseSource+' chose the wrong source and '+(missing.length-falseSource)+' missed the boundaries. Only '+direct.length+' of the 28 drawings where you moved the origin matched. Keeping the starting candle was an easier task at '+each.filter(t=>!t.moved&&t.correct).length+' of 95.');
p('## Which evidence was available');
p('With the saved source supplied, 116 of 123 geometries were possible immediately after the two confirming bars. With only the original proposed pivot available and the chart stopped two bars later, 104 were possible and first picks improved from 69 to 76. Allowing all candles closed before the return raised first picks to 85. Seven custom matches required a later defended extreme. The review tool can show these after confirmation. The simulation keeps the original zone fixed.');
table(['Case','Earliest matching geometry','Minutes before return','First pick','Your zone','New edges'],late.map(t=>
  [link(t.id),time(t.earliest),(t.returnTime-t.earliest)/60,t.option,price(t.submitted),price(t.proposed)]));
p('## Unassisted scanner at the same 123 returns');
p('Each check rebuilds the prior 36 hours from the local M1 archive with no supplied direction or origin. A test time is supplied for measurement. The scanner must form its own pivot before the return. The table separates a band present in the book from the pivot selected on a return. Strong means the rejection cleared the existing intent filter. These counts do not establish an order or imply the trader wanted to enter every example.');
table(['Population','Scanner','Source active','Right band in book','Chosen origin','Chosen origin and band','Also strong'],
  ['all','custom','forward'].flatMap(k=>['independent','scanner','contest'].flatMap(id=>{
    if(k==='forward'&&id==='independent')return [];
    const v=k==='forward'?(id==='contest'?ranked:funnel).stats.forward:
      id==='contest'?ranked.stats[k].scanner:funnel.stats[k][id];
    return [[k==='forward'?'2026 (30)':k==='all'?'All (123)':'Custom (29)',id==='scanner'?name.ranking:name[id],v.active,v.drawing,v.picked,v.matched,v.strong]];
  })));
p('For the custom-only variant, the first blocking reasons were 8 missing origins, 48 wrong widths, 3 unqualified contacts, 37 competing pivots and 11 weak reactions. Sixteen cleared all of those stages. The return-time correction learned from '+read('events.json').competitors+' pivots across 98 reviewed competitions using the original scanner. All 25 missing examples remain in evaluation. The new choice displaced correct custom picks on '+link('Z086')+' and '+link('Z110')+'. It stays isolated.');
p('## Journal check');
p('There were 14 rule-eligible journal examples. An entry match requires the correct origin, side, interval and type of return, plus a simulated fill on the taught confirmation clock. It does not require exact stop, target or fill price. Seven rejected examples were checked separately. The custom-only and extra competition versions opened zero on those controls.');
table(['Policy','Source chosen','Band and event selected','Entry matched','Target within 0.50'],
  Object.entries({independent:'before',custom:'custom',specialist:'specialist',ranking:'ranking',broad:'broad'}).map(([k,key])=>{
    const v=journal.stats.eligible[key];return [name[k],v.selected,v.selectedBand,v.matchedEntry,v.target];
  }));
table(['Trade','Taught zone','Scanner at taught origin','Overlap','Outcome of check'],journal.rows.filter(t=>t.eligible).map(t=>
  [t.id,price(t.expected),price(t.after.before),pct(t.after.iou),t.after.matchedEntry?'Matched':t.after.decision]));
p('The competing-source correction still matched '+contest.stats.eligible.after.matchedEntry+'/14. The original risk limits remain in force. The two reward skips were below 2R. Reviewing a drawing alone cannot justify removing an entry safeguard.');
p('## Locked historical simulations');
p('One R is the simulated initial risk per trade. Net and drawdown use completed trades. Gaps, unresolved exits and ambiguous barrier order remain unknown. The reserved years are earlier market regimes from the [paired XAUUSD archive]('+read('archive.json').source+'/tree/'+read('archive.json').commit+'), separate from local MT5. These are historical transfer checks, not forward trading. No hand-drawn truth labels exist on those years. The 2017 test was registered separately after the 2018–2019 result.');
const head=['Policy','Resolved','Wins','Unknown','Net R','Max drawdown R'];
const metric=(key,v)=>[name[key],v.n,v.wins,v.unknown,num(v.netR),num(v.drawdownR)];
p('### MT5 development tape · 43 days in August and September 2026');
table(head,Object.entries({current:ticks.current,independent:ticks.baseline,custom:prior('regression.json').runs[0].after,
  specialist:prior('specialist-regression.json').runs[0].after,ranking:ticks.after,broad:read('broad-regression.json').runs[0].after,contest:contest.stats.ticks}).map(([k,v])=>metric(k,v)));
for(const [title,a,period] of [['2018–2019',sim,'both'],['2017 follow-up',extra,'year2017']]){
  p('### '+title+' · Next minute open and an extra 0.10 on the ask');
  table([...head,'Stress resolved','Stress unknown','Stress net R','Stress drawdown R'],a.runs.filter(t=>t.protocol==='nextOpen'&&t.period===period).map(t=>{
    const u=a.runs.find(r=>r.period===period&&t.name===r.name&&r.protocol==='adverse');
    return [...metric(t.name,t),u.n,u.unknown,num(u.netR),num(u.drawdownR)];
  }));
  p('Frozen experiment fingerprint `'+a.digest+'`.');
}
table(['R3 custom only','Minutes retained','Gaps','Normal net R','Stress net R'],[...standard,...extra.runs.filter(t=>t.name==='ranking'&&t.protocol==='nextOpen')].map(t=>{
  const a=t.period==='year2017'?extra:sim,c=a.coverage[t.period];
  return [t.period.slice(4),c.kept,c.gaps,num(t.netR),num(a.runs.find(r=>r.period===t.period&&r.protocol==='adverse'&&r.name===t.name).netR)];
}));
p('On the two-year normal run, '+total(s=>s.gates.changed)+' incoming bands changed out of '+total(s=>s.gates.candidates)+'. Only '+newTrades.length+' of '+subset('ranking').length+' opened positions used a new custom width. '+same.length+' shared their side and entry time with the older specialist. The later confirmation path triggered '+total(s=>s.gates.revisions)+' times. '+declined+' of '+orders+' order checks ('+pct(declined/orders)+') failed the minimum reward at the nearest opposing zone. A confirmation record is separate from a fill. Unknown outcomes are substantial, so small differences in R are inconclusive.');
p('## What to work on next');
p('Preserve successful paired and impulse drawings before allowing an origin override. Separately label competing sources at the same M5 return, including cases with no intended entry. Capture which inner edge was knowable at formation and which appeared later. Test how often the opposing shelf is genuinely major before changing target selection. Keep the 2R minimum and session rules intact. These three years are now used evidence.');
p('## Every custom zone');
p('The rank column gives the first matching drawing among all raw candidates, before choosing alternatives for display. Scanner shows the first obstacle or success at the return.');
table(['Chart','Saved source and interval','R2 → R3 rank','R3 review pick','Overlap','Right source','Scanner'],review.map(t=>[
  link(t.id),full(t.submitted),t.oldRank+' → '+t.rank,t.option+' '+price(t.proposed),pct(t.reviewIoU),t.sourceOK?'Yes':'No',t.scanner.reason]));
p('## Every first-choice miss');
table(['Chart','Expected shape','Submitted','R3 pick','Matching method','Raw rank'],missing.map(t=>[
  link(t.id),by(cv,t.id).shape,full(t.submitted),full(t.proposed),t.matchingOption,t.rank]));
p('## Verification');
p(parity.device+' · '+parity.coefficients+' exported coefficients across 19 fits · largest CPU difference '+parity.maxError.toExponential(2)+' · identical options on '+parity.identicalViews+' reviews. The extra source correction was fitted separately on CPU. [All cases](cases.json) · [Journal details](journal.json) · [Two-year trade ledger](results.json) · [2017 ledger](contest-results.json) · [Reproduction guide](../../ranking/README.md).');
save('cases.json',each);
writeFileSync(path('analysis.md'),md.join('\n'));
console.log('Case report',each.length,'custom',review.length,'misses',missing.length,'blocked',declined,'checks',orders);

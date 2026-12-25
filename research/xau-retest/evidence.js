function perf(key=state.key,cost=state.cost,period=state.period){
 if(period==="quotes")return getrow(D.quotes,key,cost);
 const rows=period==="external"?D.remote.filter(r=>r.source==="alternate"):D.performance;
 return getrow(rows.filter(z=>z.period===period),key,cost);
}
const table=(columns,rows)=>`<div class="sheet"><table><thead><tr>${columns.map(c=>`<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
const ints=t=>amount(t.family_lo)+" to "+amount(t.family_hi);
const periods={
 quotes:"The quote test covers 400 broker sessions from June 2025 through December 16, 2026. All three rules failed the higher-cost test.",
 quote_window:"These reconstructed trades span the same months as the quote test. Each path applies its own spread, timing, stop clearance and daily checks.",
 final:"January 2025 through December 16, 2026 was scored after the rules were fixed. These dates also appeared in a previous XAUUSD study.",
 dev:"This is the data used to find settings. Trying many combinations makes the strongest historical results look better than they may be.",
 validation:"These two years were used to check candidates. The first rule was chosen from six finalists. None of them met all selection criteria.",
 external:"The separate feed covers January 2025 through July 2026. During 08:00–18:59, 82.62% of available minutes opened wider than the $0.50 cap. The two feeds share the same market periods."
};
function statusNote(k){
 return {
 A:"At base costs, a single winner spanning a 200.6-second quote gap outweighed the entire $1.05 gain. Excluding that trade leaves a $59.60 loss.",
 B:"The later retest reduced frequency. Just 36 trades qualified on the quote archive, and only six reached the full target at base costs.",
 C:"Using time at price avoided relying on volume from another venue. The setup lost $190.55 across 67 trades on MT5 quotes at base costs."
 }[k];
}
function paintCurve(){
 const svg=$("curve"),W=svg.clientWidth,H=svg.clientHeight;
 if(W<100)return;
 const both=["normal","adverse"].map(cost=>D.paths[state.key+cost][state.period]);
 const a=both.flat();
 if(!a.length)return;
 const left=W<450?48:64,right=W-14,top=16,end=H-30;
 const t0=Math.min(...a.map(x=>x[0]))-86400,t1=Math.max(...a.map(x=>x[0]));
 let m=Math.min(0,...a.map(x=>x[1])),M=Math.max(0,...a.map(x=>x[1]));
 const extra=Math.max(500,(M-m)*.075);m-=extra;M+=extra;
 const x=t=>left+(right-left)*(t-t0)/(t1-t0),y=q=>top+(end-top)*(M-q)/(M-m);
 const step=tickSize((M-m)/5);
 let shape="";
 for(let q=Math.ceil(m/step)*step;q<=M;q+=step){
   shape+=ln(left,y(q),right,y(q),q===0?"#59667c":colors.line)+txt(left-7,y(q)+4,(q<0?"−":"")+"$"+num(Math.abs(q)/100,0),colors.sub,W<450?10:11.5,"end");
 }
 const ticks=W<450?3:6;
 for(let i=0;i<ticks;i++){
   const t=t0+(t1-t0)*i/(ticks-1);
   shape+=txt(x(t),H-7,new Date(t*1000).toLocaleDateString("en-GB",{month:"short",year:"2-digit",timeZone:"UTC"}),colors.sub,11,i===0?"start":i===ticks-1?"end":"middle");
 }
 const selected=state.cost==="normal"?0:1;
 for(const k of [1-selected,selected]){
   const chosen=selected===k,c=chosen?colors.purple:"#738199";
   const path=both[k],last=path.at(-1);
   if(!last)continue;
   const points=path.map(([t,b])=>`H${x(t).toFixed(2)}V${y(b).toFixed(2)}`).join("");
   shape+=`<path fill="none" stroke="${c}" stroke-width="${chosen?2.1:1.35}" d="M${left} ${y(0)}${points}H${right}"/><circle fill="${c}" cx="${right}" cy="${y(last[1])}" r="3.5"/>`;
 }
 svg.setAttribute("viewBox",`0 0 ${W} ${H}`);
 svg.innerHTML=shape+'<g id="curvepointer"></g>';

 const text=$("curvelegend"),note="Drag or hover for closed P/L";
 text.innerText=note;
 svg.onpointermove=e=>{
   const cx=Math.max(left,Math.min(right,e.clientX-svg.getBoundingClientRect().left)),t=t0+(t1-t0)*(cx-left)/(right-left);
   const values=both.map(p=>p.filter(z=>z[0]<=t).at(-1)?.[1]||0);
   $("curvepointer").innerHTML=ln(cx,top,cx,end,colors.sub,"stroke-dasharray='3 4'")+values.map((v,i)=>`<circle cx="${cx}" cy="${y(v)}" r="3" fill="${i===selected?colors.purple:colors.sub}"/>`).join("");
   text.innerText=date(t)+"  /  "+usd(values[0],true)+" base  /  "+usd(values[1],true)+" higher";
 };
 svg.onpointerleave=()=>{$("curvepointer").innerHTML="";text.innerText=note};
}
function sizeReview(){
 const find=t=>getrow(t.filter(r=>r.capital===state.size));
 const x=find(D.sizes),w=find(D.challenges.filter(s=>s.source==="ticks"));
 $("account").innerHTML=`<div class="terms">
  ${row("Quote trades",x.n)}
  ${row("Worst day",amount(x.daily_usd)+"  /  "+pct(x.tick_daily))}
  ${row("Peak drawdown",amount(x.peak_usd)+"  /  "+pct(x.tick_dd))}
  ${row("Days at or above 4%",x.tick_breaches)}
  ${row("Reached 8% in 60 sessions",w.target+" of "+w.spans)}
  ${row("Hit a loss limit first",w.total+w.daily+" of "+w.spans)}
  </div>`;
}
function renderEvidence(){
 const k=state.key,z=perf(),stress=perf(k,"adverse");
 const quotes=state.period==="quotes",external=state.period==="external";
 const allModels=Object.keys(label).map(a=>{
   const r=perf(a),b=perf(a,"normal"),h=perf(a,"adverse");
   return `<tr class="${a===k?"selected":""}"><td><button class="textlink" data-model="${a}">${label[a]}</button></td>
    <td>${r.n}</td><td>${pct(r.win)}</td><td>${pct(r.hit)}</td><td>${num(r.pf,3)}</td>
    <td>${signed(b.net)}</td><td>${signed(h.net)}</td><td>${pct(r.tick_daily??r.daily)}</td></tr>`;
 });
 const delays=D.delays.filter(r=>r.model===k);
 const changed=D.changes.filter(r=>r.model===k&&r.cost==="adverse"&&r.setting!=="reference");
 const nBad=changed.filter(c=>c.net<=0).length;
 const tableModel=table(["Setup","Trades","Won","Target hit","Profit factor","Base P/L","Higher P/L","Worst day"],allModels);
 const c=state.cost==="normal";
 const warning=quotes?statusNote(k):external?"Other-feed quotes use end-of-minute bars. Its different spread and feed cannot establish a separate profitable period.":"Candle exits cannot resolve the sequence inside a minute. If both levels are hit, the stop takes priority.";
 const dateLabel=quotes?"Quote path":external?"Alternate bars":"MT5 candles";
 $("evidence").innerHTML=`<div class="analysis">
  <div class="brief">
   ${field("Net P/L",amount(z.net,true),cls(z.net))}
   ${field("Average trade",amount(z.expect,true),cls(z.expect))}
   ${field("Profitable trades",z.wins+" / "+z.n)}
   ${field("Peak drawdown",pct(z.tick_dd??z.dd))}
   ${field("Longest loss streak",z.streak)}
  </div>
  <div class="curvewrap">
   <figure><div class="title-small"><h3>Closed P/L</h3><span class="quiet">${dateLabel} in USD</span></div>
    <svg id="curve" aria-label="Cumulative closed profit and loss for two costs" role="img"></svg>
    <figcaption class="legend"><span><i class="${c?"accent":"muted"}"></i>Base</span><span><i class="${!c?"accent":"muted"}"></i>Higher</span><span id="curvelegend"></span></figcaption>
   </figure>
   <aside><div class="terms">
   ${row("Full target",z.targets+" / "+z.n)}
   ${row("Stops",z.stops)}
   ${row("Time exits",z.time)}
   ${row("Largest loss",amount(z.worst),"loss")}
   ${row("Net without top trade",amount(z.without_best,true),cls(z.without_best))}
   ${row("Mean trade interval",ints(z))}</div>
   <p class="fine">${warning}</p></aside>
  </div>
  </div>
  <div class="part"><h3>Three retest rules</h3><p class="fine">${periods[state.period]} Stats follow the selected cost. The two P/L columns each use their own eligible trades.</p></div>
  ${tableModel}
  <div class="pair">
   <div class="summarybox">
    <div class="title-small"><h3>Account sensitivity</h3><label class="select"><select aria-label="Reference account" id="capital">${[1000,2500,5000,10000,25000,50000,100000].map(v=>`<option value="${v}" ${state.size===v?"selected":""}>$${num(v,0)}</option>`).join("")}</select>${ico("down")}</label></div>
    <p>MT5 quote replay with 0.05 lots and a 4% daily risk guard.</p><div id="account"></div>
    <p>Each 60-session window starts fresh with an illustrative 8% profit goal and a 10% total loss limit. Windows overlap. Counts describe this history only.</p>
   </div>
   <div class="summarybox"><h3>What changes the result?</h3><p>${nBad} of ${changed.length} small changes lost money in the 2025–26 candle test at higher costs. This check varied one setting at a time.</p>
    <div class="terms">${delays.map(d=>row(d.latency_ms+" ms minimum delay",amount(d.net,true),cls(d.net))).join("")}</div>
    <p>Delays use the original MT5 quotes and base costs. The first eligible quote can arrive later. No delay was chosen from this comparison.</p>
   </div>
  </div>
  <div class="rulesheet">
   <details><summary>How to read the risk and uncertainty figures</summary>
   <p>Dollar results use USD. The reference account is $10,000 unless the account selector says otherwise. A winning time exit can earn much less than a full target. Profit factor divides gross gains by gross losses. The line chart shows closed profits. Risk figures also include floating losses.</p>
   <p>The interval resamples calendar months 60,000 times. The two tails divide a 5% error level among three final rules. The ordinary 95% monthly interval is ${amount(z.lo)} to ${amount(z.hi)} per trade. The adjustment cannot undo all prior searches. Zero inside the range leaves losses plausible.</p>
   <p>Peak drawdown measures a fall from an equity high. The quote paths use actual ordering. Candle estimates allow the best observed price before the worst. Worst day measures the largest decline from the opening balance divided by the smaller of that balance and initial capital. Gap losses can exceed the planned stop.</p></details>
   <details><summary>Data coverage and limits</summary>
    <p>MT5 supplied ${num(D.history.frames.M1.n,0)} M1 bars and ${num(D.history.frames.M5.n,0)} M5 bars from June 2004 through December 16, 2026. M1 aggregation matched the higher timeframe OHLC bars. The quote window contains ${num(D.coverage.recent_quote_archive.rows,0)} quotes. Of 536,346 M1 bars, 379 timestamps failed a tick consistency check. None overlapped an executed replay. A separate 200.6-second quote interruption affected one winner.</p>
    <p>The alternate <a href="${D.cross.source}" target="_blank" rel="noopener noreferrer">public Dukascopy archive</a> was rebuilt from bid and ask candles. It is a different price feed in overlapping periods. Volume, queue position, leverage, actual commissions, account restrictions, price impact and news constraints are not guaranteed by this research.</p>
    <p>All prices are historical. The earlier breakout study used some of these dates. The results cannot establish that a funding program will be passed.</p>
   </details>
  </div>`;
 $("capital").onchange=e=>{state.size=Number(e.target.value);sizeReview()};
 sizeReview();paintCurve();
}
function filtered(){
 return book().map((t,index)=>({t,index})).filter(({t})=>
   (!$("month").value||day(t.when).startsWith($("month").value))&&($("side").value==="all"||t.d===Number($("side").value))&&($("exit").value==="all"||t.result===$("exit").value)).reverse();
}
function ledger(){
 const rows=filtered();
 $("count").innerText=rows.length+" of "+book().length;
 $("csv").disabled=!rows.length;
 $("ledger").innerHTML=rows.length?`<table><thead><tr>${["Trade time","Zone","Side","Entry","Stop","Target","Exit","Held","Result","Net P/L"].map((s,i)=>`<th scope="col" class="${i<3?"left":""}">${s}</th>`).join("")}</tr></thead><tbody>${rows.map(({t,index})=>`<tr class="${index===state.index?"selected":""}">
 <td><button class="textlink" data-review="${index}">${date(t.when)}, ${hm(t.when)}</button></td><td class="left">${setup(t)}</td>
 <td class="left ${cls(t.d)}">${side(t)}</td><td>${px(t.fill)}</td><td>${px(t.SL)}</td><td>${px(t.TP)}</td><td>${px(t.exit_price)}</td><td>${duration(t.exit_ms-t.entry_ms)}</td>
 <td>${t.result}${t.gap?' <span class="warn" title="Quote gap">!</span>':''}</td><td class="${cls(t.net)}">${usd(t.net,true)}</td></tr>`).join("")}</tbody></table>`:'<p class="empty">No trades match. Reset the filters or select another setup.</p>';
}
function exportCSV(){
 const head="symbol,method,cost,side,lots,zone_far,zone_near,zone_known,first_touch,signal_candle,entry_time,spread,fill,stop_loss,take_profit,risk_usd,reward_usd,reward_per_risk,exit_time,exit_price,result,net_usd,max_quote_gap_seconds";
 const time=t=>new Date(t).toISOString().slice(0,23).replace("T"," ");
 const f=v=>(v/100).toFixed(2);
 const list=filtered().reverse().map(({t})=>["XAUUSD",label[t.k],t.cost,side(t),0.05,f(t.far),f(t.edge),time(t.known*1000),time(t.touch*1000),time(t.signal*1000),time(t.entry_ms),f(t.quote_spread),f(t.fill),f(t.SL),f(t.TP),f(t.risk),f(t.planned),(t.planned/t.risk).toFixed(4),time(t.exit_ms),f(t.exit_price),t.result,f(t.net),t.max_idle_ms/1000].join(","));
 const url=URL.createObjectURL(new Blob([[head,...list].join("\r\n")],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download=`XAUUSD-${state.key}-${state.cost}.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
const steps={
 A:[
 ["Mark the band","Start with a confirmed hourly swing low, a compact hourly supply base or the edges of the completed 08:00–13:59 range. A swing low requires rising H4 bias. Selling a range high requires falling H4 bias."],
 ["Wait for the first return","The first touch starts a 12-candle clock. A close too far through the band or a wick more than half an hourly ATR beyond its far side invalidates the setup."],
 ["Read the next M1 closes","After the touch candle, a long needs an up candle closing above the near edge and the previous three highs. A short needs a down candle below the near edge and the previous three lows."],
 ["Model the next quote","Use 08:00–18:59 on the MT5 clock. The $3.50 stop must clear the near edge by $0.20 on the executable side. The target is $12.25 from the simulated fill."]
 ],
 B:[
 ["Mark a failed break","Look back 120 continuous M1 candles. A sweep through the extreme must reclaim it during the sweep candle or the next three candles. The total excursion must reach half the preceding M1 ATR."],
 ["Require a separate displacement","Within eight more candles, the close must clear the sweep candle and three prior highs for a long, or lows for a short. The body must cover 30% of the pre-sweep M1 ATR."],
 ["Retest the opposing candle","Use the last opposing candle from sweep to breakout. Retest within 12 candles. On the touch or next two bars, require a directional close past the zone in the outer 35% of the candle."],
 ["Model the next quote","Use 14:00–18:59. Half the hourly ATR, rounded up to $0.05 and bounded at $3.00–4.50, sets the stop. It must clear the retest wick by $0.20. M1 ATR must be 25–40% of that distance."]
 ],
 C:[
 ["Build the morning profile","From 08:00 to 13:59, count each price row reached in each 30-minute block once. Use a row near 5% of H1 ATR, rounded up to $0.05. Expand from the most occupied row to cover at least 70% of activity."],
 ["Require a move away","After 14:00 the first M5 close at least 0.35 hourly ATR outside a value boundary activates the band. Demand forms around the upper boundary after an upward move. Supply forms around the lower one after a downward move."],
 ["Require the first retest","Wait up to three hours for a return. Within 12 M1 bars including the touch, require a directional close past the near edge in the last third of the candle. The body must span 15% of M1 ATR. Follow the closed H4 bias."],
 ["Model the next quote","Use 14:00–18:59. The $3.00 stop must clear the near edge by $0.20, and the target is $10.50 from the modeled fill."]
 ]};
function calc(){
 const t=chosen(),numValue=id=>$(id).valueAsNumber,c=state.cost==="normal";
 const start=numValue("calc-start"),open=numValue("calc-open"),spent=numValue("calc-spent"),fill=numValue("calc-fill"),taken=numValue("calc-trades");
 const line=$("calc-out");
 if(![start,open,spent,fill,taken].every(Number.isFinite)||start<=0||open<=0||spent<0||fill<=0||taken<0||!Number.isInteger(taken)||taken>2||!all("#calculator input").every(x=>x.validity.valid)){
   line.innerHTML='<p class="warn">Use positive USD amounts, a nonnegative daily loss and an entry count from 0 to 2.</p>';return;
 }
 const price=Math.round(fill*100),sl=price-(t.fill-t.SL),tp=price+(t.TP-t.fill);
 const available=Math.floor(Math.round(100*Math.min(start,open))*.04)-Math.round(100*spent);
 const cushion=available-t.risk-250,boundary=t.k==="B"?t.wick:t.edge;
 const room=(boundary-sl)*t.d-(t.d<0?t.quote_spread:0);
 const gate=taken>=2?"Two entries already used":cushion<=0?"Daily budget too small":sl<=0||tp<=0?"Invalid prices":room<20?"Stop does not clear the zone":t.planned<t.risk*3?"Reward is below the minimum":"Fits the modeled size limits";
 line.innerHTML=`<div class="terms">
 ${row("Stop price",px(sl))}${row("Target price",px(tp))}${row("Risk including exit costs",usd(t.risk))}${row("Planned reward",usd(t.planned))}
 ${row("Risk to reward","1 : "+num(t.planned/t.risk))}${row("Remaining daily budget",usd(available))}${row("After risk and $2.50 reserve",usd(cushion),cushion<=0?"loss":"")}</div>
 <div class="result"><b class="warn">${gate}</b><p>Paper calculation only. The setup failed validation. This check cannot approve a trade.</p></div>`;
}
function rulebook(){
 const t=chosen(),c=state.cost==="normal";
 const cards=steps[state.key].map(([title,detail])=>`<li><strong>${title}.</strong> ${detail}</li>`).join("");
 $("method").innerHTML=`<div class="titlebar"><h2>${label[state.key]}</h2><button class="textlink" data-open="replay">Open replay ${ico("go")}</button></div>
 <div class="rules-grid">
  <div class="rulesheet"><h3>One-minute entry sequence</h3>
   <p>These are the instructions the simulation followed. All three setups failed the reliability checks.</p>
   <ol>${cards}</ol>
   <h3>When the model skips a trade</h3>
   <p>Skip if the H1 average true range is below $4, the entry spread exceeds $0.50 before stress, market data is stale, an opposite signal shares the timestamp or there is insufficient stop room. A pre-entry spread estimate also has to pass.</p>
   <p>Only one position is allowed. Wait 30 minutes after an exit. Stop at two entries per broker day or sooner if the planned loss plus $2.50 would use up 4% of the smaller of initial and day-opening capital.</p>
  </div>
  <div class="rulesheet" id="calculator">
   <h3>Check the risk</h3>
   <p>Uses the selected ${side(t).toLowerCase()} replay from ${date(t.when)} at ${hm(t.when)}. Change the hypothetical fill and account limits. The zone, stop distance and modeled spread stay fixed.</p>
   <label class="row">Starting balance ($)<input id="calc-start" type="number" min="0.01" step="0.01" max="100000000" value="${state.size}"></label>
   <label class="row">Day opening balance ($)<input id="calc-open" type="number" min="0.01" step="0.01" max="100000000" value="${state.size}"></label>
   <label class="row">Loss today ($)<input id="calc-spent" type="number" min="0" step="0.01" value="0"></label>
   <label class="row">Entries used today<input id="calc-trades" type="number" min="0" max="2" value="0"></label>
   <label class="row">Modeled fill ($)<input id="calc-fill" type="number" min="0.01" max="999999" step="0.01" value="${(t.fill/100).toFixed(2)}"></label>
   <div id="calc-out"></div>
   <button id="reset-risk" class="textlink">Reset example</button>
  </div>
 </div>
 <div class="rulesheet">
 <details open><summary>Prices, sizing and costs</summary>
  <p>One lot represents 100 ounces on this USD demo contract. At 0.05 lots, each $1 price movement changes gross P/L by $5. The target is at least $10.50 and at least 3.5 times the stop distance, rounded up to the next $0.05. Planned reward after modeled costs must be at least three times planned risk.</p>
  <p>${c?"Base costs assume $0.05 adverse slippage at each fill, $0.35 total commission and a 250 ms delay.":"Higher costs add $0.12 spread, assume $0.12 adverse slippage on each side, $0.50 commission and a 750 ms delay."} The simulated entry includes spread and entry slippage. The first quote after the minimum delay must arrive within 10 seconds. A long enters at ask and exits at bid. A short enters at bid and exits at ask. Both sides include slippage.</p>
  <p>After 120 minutes the model exits at the first available quote. Profits can be smaller than the target. Stops can slip. For candle tests, the opening price has priority, followed by the stop on ambiguous bars.</p></details>
 <details><summary>Definitions of the zones</summary>
   <p>ATR here is the simple mean of the last 14 completed true ranges. The H4 direction compares the previous completed H4 close with its 20-bar exponential average and the average with its value three bars earlier. Both comparisons must have the same sign.</p>
   <p>An hourly swing low is lower than the two lows on either side. The second bar to its right must close above the pivot high and at least one prior ATR above the low. A compact supply base has a range of at most 1.05 prior ATR and a body of at most 0.62 ATR. A two-hour move away must break the preceding six-bar low. Session bands use 12% of H1 ATR on each side.</p>
   <p>These price bands mark historical reactions. They cannot show unfilled orders, identities of buyers or sellers, or true exchange order flow. The complete mechanical conditions and time cutoffs are in the companion research files.</p></details>
 <details><summary>Selection history and sources</summary>
   <p>The three initial screens tested 960 zone rules, 256 failed-break rules and 128 profile rules. Some were duplicates or had too few trades. The study also examined refinements, neighboring settings and a rolling prediction model. All figures are historical simulations.</p>
   <p>The first six finalists all lost money in 2023–24. The later rules were different hypotheses on the same market. Dates used for earlier research are not fresh data.</p>
   ${table(["First shortlist","Development win","2023–24 trades","2023–24 net"],D.initial.map(v=>`<tr><td>${plain(v.candidate)}</td><td>${pct(v.dev_win)}</td><td>${v.val_n}</td><td>${signed(v.val_net)}</td></tr>`))}
   <p>Reference material includes <a href="https://www.metatrader5.com/en/terminal/help/algotrading/tick_generation" target="_blank" rel="noopener noreferrer">MT5 quote simulation</a>, <a href="https://www.mql5.com/en/docs/constants/structures/mqlrates" target="_blank" rel="noopener noreferrer">MT5 bar fields</a> and <a href="https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/" target="_blank" rel="noopener noreferrer">profile concepts</a>.</p>
 </details></div>`;
 all("#calculator input").forEach(e=>e.oninput=calc);
 $("reset-risk").onclick=rulebook;
 calc();
}

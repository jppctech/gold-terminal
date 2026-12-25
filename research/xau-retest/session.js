function sessionPage(){
 const summary=D.forward,snapshot=D.snapshot;
 const panel=$("watch");
 const now=snapshot||null;
 let html="";
 if(now){
  html+=`<div class="titlebar"><h2>Session snapshot</h2><span class="quiet">${plain(now.closed)} MT5 chart clock</span></div>
   <div class="summarybox"><div class="row"><h3>Paper only</h3><span class="warn">No trade approved</span></div>
   <p>This snapshot was taken at ${plain(now.created_utc)} UTC. It does not update in the background. The last completed M1 closed at ${px(now.last)}. All three setups failed the research checks.</p></div>
   <div class="part"><h3>Closed candles</h3><p class="fine">Only the data available at the snapshot is visible here. Change the setup at the top to inspect its conditions.</p></div>
   <div class="stage"><div class="plot"><div class="chartbody"><div id="sread"></div><svg id="session-plot" role="img" aria-label="Recent completed M1 candles"></svg></div></div><aside id="ticket-live"></aside></div>`;
  const rows=Object.keys(label).map(k=>{
    const entry=now.rules[k];
    return `<tr class="${state.key===k?"selected":""}"><td><button class="textlink" data-model="${k}">${label[k]}</button></td><td>${plain(entry.window)}</td><td>${entry.candidates}</td><td>${entry.scheduled}</td><td>${plain(entry.position)}</td></tr>`;
  });
  html+=`<div class="part"><h3>Current broker day</h3><p class="fine">Each rule runs separately. Candidate counts precede final spread, clearance and timing checks. Positions are paper examples only.</p></div>`+table(["Setup","Entry hours","Candidates","Paper entries","Status"],rows);
 }
 if(summary){
  const rows=Object.keys(label).map(k=>{
   const o=summary.rules[k];
   return `<tr><td>${label[k]}</td><td>${o.forecast}</td><td>${o.checked}</td><td>${o.trades}</td><td>${signed(o.net)}</td><td>${o.match?"Matched":"Check coverage"}</td></tr>`;
  });
  html+=`<div class="part"><h3>December 17 observation</h3><p class="fine">The three rules were recorded before the first entry window. This is a software and timing check. A single session cannot establish an edge.</p></div>`+table(["Setup","Recorded signals","Rebuilt signals","Paper fills","Quote P/L","Events"],rows)+`<div class="summarybox" style="margin-top:16px"><h3>Coverage</h3><p>${plain(summary.description)}</p><p>Quotes are replayed with the model's assumed latency. The journal records decisions after each closed minute. It is neither an order log nor evidence of live fills.</p></div>`;
 }
 panel.innerHTML=html;
 if(!now)return;
 const r=now.rules[state.key],z=r.zone;
 const source=z?`<div class="levels">${row("Near edge",px(z.edge))}${row("Far edge",px(z.far))}${row("Known since",hm(z.known))}</div>`:"";
 $("ticket-live").innerHTML=`<div class="intro"><h2>${plain(r.stage)}</h2><p>${plain(r.note)}</p></div>
  ${source}<div class="terms">${row("H1 ATR",usd(now.atr))}${row("H4 bias",plain(now.bias))}${row("Spread at capture",usd(now.spread))}</div>
  <div class="result"><b class="warn">Research only</b><p>Any historical fill uses the base-cost model. Do not use an old candle or delayed snapshot as a new entry.</p></div>`;
 const band=z?{start:z.known,lo:Math.min(z.edge,z.far),hi:Math.max(z.edge,z.far),name:z.d>0?"Demand":"Supply",color:z.d>0?colors.up:colors.loss}:null;
 plotBars($("session-plot"),now.bars,{tf:"M1",zone:band,label:"sread",levels:[{label:"Close",price:now.last,fromLeft:true,color:colors.purple}]});
}

"use strict";
const $=id=>document.getElementById(id);
const all=selector=>Array.from(document.querySelectorAll(selector));
const D=JSON.parse($("payload").textContent);
const label={A:"Hourly and session return",B:"Failed break and retest",C:"Time-at-price boundary"};
const colors={line:"#2b3342",grid:"#242b38",sub:"#a2afc2",up:"#48d6ad",loss:"#ff7e90",gold:"#e5be77",purple:"#acafff",text:"#edf1fa"};
const state={page:"replay",key:"A",cost:"normal",index:0,step:0,speed:1,timer:null,period:"quotes",size:10000};
const ico=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const plain=x=>String(x).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const num=(x,n=2)=>Number(x).toLocaleString("en-US",{minimumFractionDigits:n,maximumFractionDigits:n});
const amount=(x,plus=false)=>(x<0?"−":x>0&&plus?"+":"")+"$"+num(Math.abs(x));
const usd=(x,plus=false)=>amount(x/100,plus);
const px=x=>num(x/100);
const pct=x=>num(x,2)+"%";
const cls=x=>x>0?"up":x<0?"loss":"";
const signed=x=>`<span class="${cls(x)}">${amount(x,true)}</span>`;
const stamp=t=>new Date(t*1000).toISOString();
const hm=t=>stamp(t).slice(11,16);
const day=t=>stamp(t).slice(0,10);
const hms=t=>stamp(t).slice(11,19);
const date=(t,year=true)=>new Date(t*1000).toLocaleDateString("en-GB",{day:"2-digit",month:"short",...(year?{year:"numeric"}:{}),timeZone:"UTC"});
const duration=ms=>{const sec=Math.max(0,Math.round(ms/1000));return sec<60?sec+"s":Math.floor(sec/60)+"m "+sec%60+"s"};
const book=()=>D.tickets[state.key+state.cost];
const chosen=()=>book()[state.index];
const getrow=(tab,method=state.key,cost=state.cost)=>tab.find(d=>d.model===method&&d.cost===cost);
const row=(key,value,c="")=>`<div class="row"><span>${key}</span><b class="${c}">${value}</b></div>`;
const field=(key,value,c="")=>`<div><span>${key}</span><b class="${c}">${value}</b></div>`;
const setup=t=>t.source==="H1 Base"?"Hourly base":t.source==="H1 Swing"?"Hourly swing":t.source==="Europe"?"Morning range":t.k==="C"?"Value area":"Failed break";
const side=t=>t.d===1?"Long":"Short";
const zone=t=>t.d===1?"Demand":"Supply";
const caption=t=>zone(t)+" at "+px(Math.min(t.edge,t.far))+"–"+px(Math.max(t.edge,t.far));
const pts=t=>({origin:0,touch:1,signal:t.entry_ix-t.touch_ix,entry:t.entry_ix-t.touch_ix+1,exit:t.bars.length-t.touch_ix+1});
function clearClock(){if(state.timer)clearInterval(state.timer);state.timer=null}
function stop(){clearClock();$("play").innerHTML=ico("play")+(state.step===pts(chosen()).exit?"Replay":"Play");$("play").setAttribute("aria-label",state.step===pts(chosen()).exit?"Play from retest":"Play candles")}
function play(){
 if(state.timer){stop();return}
 const max=pts(chosen()).exit;
 if(state.step>=max){state.step=0;renderReplay()}
 $("play").innerHTML=ico("pause")+"Pause";$("play").setAttribute("aria-label","Pause replay");
 let wait=state.step<=1?2:0;
 state.timer=setInterval(()=>{
   if(wait>0){wait--;return}
   state.step++;
   renderReplay();
   if(state.step<=pts(chosen()).entry)wait=1;
   if(state.step>=max)stop();
 },440/state.speed);
}
function jump(n){
 stop();
 const t=chosen();
 state.step=Math.min(pts(t).exit,Math.max(0,n));
 renderReplay();
}
function loadTrade(index,mode="exit"){
 clearClock();
 state.index=Math.min(book().length-1,Math.max(0,index));
 const t=chosen();
 state.step=pts(t)[mode];
 $("date").innerHTML=book().map((v,i)=>`<option value="${i}">${date(v.when)}  /  ${hm(v.when)}  /  ${side(v)}</option>`).reverse().join("");
 $("date").value=String(state.index);
 $("older").disabled=state.index===0;
 $("newer").disabled=state.index===book().length-1;
 $("model").value=state.key;
 $("cost").value=state.cost;
 if(state.page==="replay")renderReplay();
}
function update(key,cost,stay=false){
 const stamp0=chosen()?.when;
 state.key=key;
 state.cost=cost;
 const same=stay?book().findIndex(t=>t.when===stamp0):-1;
 loadTrade(same<0?book().length-1:same);
 if(state.page!=="replay")displayPage();
}
function replayView(t){
 const p=pts(t),k=state.step;
 const origin=k===0,entered=k>=p.entry,closed=k===p.exit;
 let bars;
 if(origin)bars=t.origin;
 else if(!entered)bars=t.bars.slice(0,t.touch_ix+k);
 else if(k===p.entry)bars=t.bars.slice(0,t.entry_ix).concat([t.at_entry]);
 else bars=t.bars.slice(0,t.entry_ix+k-p.entry);
 const cursor=origin?t.known:k===p.entry?t.entry_ms/1000:closed?t.exit_ms/1000:bars.at(-1)[0]+60;
 const selected=origin?0:closed?4:entered?3:k===p.signal?2:1;
 return {origin,entered,closed,bars,cursor,selected,signal:k>=p.signal,p};
}
function renderReplay(){
 const t=chosen(),v=replayView(t),p=v.p;
 if(!state.timer)stop();
 $("timeframe").innerText=v.origin?t.tf:"M1";
 $("chart-source").innerText=setup(t);
 $("archive-count").innerText=num(state.index+1,0)+" of "+num(book().length,0);
 $("clock").textContent=hms(v.cursor);
 $("scrub").max=p.exit;
 $("scrub").value=state.step;
 $("scrub").style.setProperty("--amt",100*state.step/p.exit+"%");
 $("scrub").setAttribute("aria-valuetext",date(v.cursor)+" "+hms(v.cursor));
 $("back").disabled=state.step<=0;$("ahead").disabled=v.closed;
 const phases=[["Zone",t.known,p.origin],["Touch",t.touch,p.touch],["Signal",t.signal,p.signal],["Entry",t.when,p.entry],["Exit",v.closed?t.exit_ms/1000:0,p.exit]];
 if(p.signal===p.touch)phases.splice(1,1);
 $("timeline").style.gridTemplateColumns="repeat("+phases.length+",1fr)";
 $("timeline").innerHTML=phases.map(([name,time,target],i)=>`<button class="${(phases.length===5?i===v.selected:i===(v.selected>0?v.selected-1:0))?"now":""}" data-step="${target}" aria-pressed="${phases.length===5?i===v.selected:i===(v.selected>0?v.selected-1:0)}">${p.signal===p.touch&&name==="Signal"?"Touch + signal":name}<small>${time&&state.step>=target?hm(time):"—"}</small></button>`).join("");
 $("replay-note").textContent=(v.origin?"Origin bars stop when the zone becomes known.":"Bid candles use the MT5 chart clock.")+" "+(v.closed?"The last candle stops at the simulated exit.":"Touch and signal labels use candle opening times.");
 ticket(t,v);
 strip();
 draw(t,v);
}
function ticket(t,v){
 const direction=cls(t.d),rr=t.planned/t.risk,hi=t.d>0,short=hi?"":" Ask prices trigger short exits.";
 const clockLabel=v.origin?"Zone confirmed":v.closed?"Paper trade":v.entered?"Entry filled":v.signal?"Signal closed":"Retest in progress";
 const story=[
 t.source==="Europe"?`The 08:00–13:59 range is complete. Its ${hi?"low":"high"} sets the ${hi?"demand":"supply"} band.`:
 t.source==="H1 Swing"?"The second hourly candle after the swing closed above the pivot high.":
 t.source==="H1 Base"?"Two hourly departure candles have closed below a compact base.":
 t.k==="B"?`Price swept ${px(t.level)}, then closed through ${px(t.broken)}. The last opposing candle sets the zone.`:
 `A five-minute close moved beyond the morning value area. Watch the first return to ${px(hi?t.vah:t.val)}.`,
 "The first touch has occurred. A closed one-minute reaction is still required.",
 t.k==="A"?`The candle closed ${hi?"above":"below"} the previous three ${hi?"highs":"lows"} at ${px(t.level)} and cleared the zone.`:
 t.k==="B"?"Price returned to the last opposing candle and rejected the zone in the trade direction.":
 "The first return rejected the value boundary. The last closed H4 bar supports the trade direction.",
 `The model used the first qualifying quote after the signal candle closed. The fill includes adverse slippage.`];
 const stepText=story[Math.min(v.selected,3)];
 const info=`<div class="intro"><div class="row"><h2>${clockLabel}</h2><span class="sidebadge ${direction}">${side(t)} &nbsp;0.05</span></div><p><b>${caption(t)}</b></p><p>${v.selected>=3?story[2]:stepText}</p></div>`;
 const levels=`<div class="levels">
  ${row('<i class="accent"></i>Entry',v.entered?px(t.fill):"Pending")}
  ${row('<i class="loss"></i>Stop loss',v.entered?px(t.SL):"—","loss")}
  ${row('<i class="up"></i>Take profit',v.entered?px(t.TP):"—","up")}</div>`;
 const terms=`<div class="terms">${row("Planned risk",v.entered?usd(t.risk):"—")}
  ${row("Planned reward",v.entered?usd(t.planned):"—")}
  ${row("Risk to reward",v.entered?"1 : "+num(rr):"—")}
  ${row("Target distance",v.entered?usd(Math.abs(t.TP-t.fill)):"—")}</div>`;
 let result;
 if(v.closed){
  const msg=t.result==="Stop"?(t.net< -t.risk?`The exit cost ${usd(-t.net-t.risk)} more than planned when price crossed the stop.`:"The stop was reached before the target."):
    t.result==="Target"?"The full target was reached. The exit includes costs.":"The 120-minute limit closed this trade at the first available quote.";
  result=`<div class="result">${row(t.result==="Time"?"Time exit":t.result==="Stop"?"Stopped out":"Target hit",usd(t.net,true),cls(t.net))}
    <p>${px(t.exit_price)} after ${duration(t.exit_ms-t.entry_ms)}</p><p>${t.gap?'<span class="warn">Quote gap of '+num(t.max_idle_ms/1000,1)+'s. The path is uncertain.</span> ':''}${msg}${short}</p></div>`;
 }else{
  result=`<div class="result"><strong>${v.entered?"Following the trade":v.signal?"Next quote required":"Wait for confirmation"}</strong><p>${v.entered?`Spread ${usd(t.quote_spread)}, entry delay ${t.entry_ms-t.when*1000} ms.${short}`:v.signal?"A wide spread, insufficient stop clearance or the risk guard can cancel the entry.":"This is a replay of a selected historical trade. Later prices are hidden."}</p></div>`;
 }
 $("ticket").innerHTML=info+levels+terms+result;
}
function strip(){
 const z=getrow(D.quotes);
 $("strip").innerHTML=field("MT5 quotes",z.n+" trades")+field("Net P/L",amount(z.net,true),cls(z.net))+field("Win rate",pct(z.win))+field("Full target",pct(z.hit))+field("Worst day",pct(z.tick_daily))+`<button data-open="results">Results ${ico("go")}</button>`;
}

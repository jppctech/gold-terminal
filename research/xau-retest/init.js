function displayPage(){
 all(".view").forEach(e=>e.hidden=e.id!==state.page);
 all("[data-nav]").forEach(e=>{if(e.dataset.nav===state.page)e.setAttribute("aria-current","page");else e.removeAttribute("aria-current")});
 $("cost").closest("label").hidden=state.page==="session";
 if(state.page==="replay")renderReplay();
 if(state.page==="results")renderEvidence();
 if(state.page==="trades")ledger();
 if(state.page==="rules")rulebook();
 if(state.page==="session")sessionPage();
}
function go(page){
 if(!["results","trades","rules","session","replay"].includes(page))page="replay";
 if(page==="session"&&!D.forward&&!D.snapshot)page="replay";
 clearClock();
 state.page=page;
 displayPage();
 window.scrollTo(0,0);
 if(location.hash!=="#view-"+page)location.hash="view-"+page;
}
function resetFilters(){for(const n of ["side","exit"])$(n).value="all";$("month").value=""}
$("model").onchange=e=>{resetFilters();update(e.target.value,state.cost)};
$("cost").onchange=e=>{resetFilters();update(state.key,e.target.value,true)};
$("period").onchange=e=>{state.period=e.target.value;renderEvidence()};
$("date").onchange=e=>loadTrade(+e.target.value);
$("older").onclick=()=>loadTrade(state.index-1);
$("newer").onclick=()=>loadTrade(state.index+1);
$("expand").onclick=()=>{
 const on=document.querySelector(".stage").classList.toggle("expanded");
 $("expand").setAttribute("aria-pressed",String(on));
 $("expand").title=on?"Show trade plan":"Expand chart";
 $("expand").setAttribute("aria-label",$("expand").title);
 renderReplay();
};
$("scrub").oninput=e=>jump(+e.target.value);
$("play").onclick=play;
$("back").onclick=()=>jump(state.step-1);
$("ahead").onclick=()=>jump(state.step+1);
$("speed").onclick=()=>{const active=!!state.timer;clearClock();state.speed=state.speed===1?2:state.speed===2?5:1;$("speed").innerText=state.speed+"×";if(active)play()};
for(const n of ["side","month","exit"])$(n).onchange=ledger;
$("clear").onclick=()=>{resetFilters();ledger()};
$("csv").onclick=exportCSV;
document.addEventListener("click",e=>{
 const target=e.target.closest("button");
 if(!target||target.disabled)return;
 const d=target.dataset;
 if(d.open||d.nav)go(d.open||d.nav);
 if(d.step!==undefined)jump(+d.step);
 if(d.model){resetFilters();update(d.model,state.cost)}
 if(d.review!==undefined){loadTrade(+d.review);go("replay")}
});
window.addEventListener("keydown",e=>{
 if(state.page!=="replay"||e.ctrlKey||e.metaKey||e.altKey||["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName))return;
 if(e.key==="Escape"&&document.querySelector(".stage.expanded"))$("expand").click();
 if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();jump(state.step+(e.key==="ArrowLeft"?-1:1))}
 if(e.code==="Space"&&e.target.tagName!=="BUTTON"){e.preventDefault();play()}
});
window.addEventListener("hashchange",()=>{if(location.hash.slice(1).replace(/^view-/,"")!==state.page)go(location.hash.slice(1).replace(/^view-/,""))});
let resize;
window.addEventListener("resize",()=>{
 cancelAnimationFrame(resize);resize=requestAnimationFrame(()=>{
   if(state.page==="replay")draw(chosen(),replayView(chosen()));
   if(state.page==="results")paintCurve();
   if(state.page==="session")sessionPage();
 });
});
document.addEventListener("visibilitychange",()=>{if(document.hidden)stop()});
document.querySelector('[data-nav="session"]').hidden=!D.forward&&!D.snapshot;
state.index=book().length-1;
loadTrade(state.index);
go(location.hash.slice(1).replace(/^view-/,"")||(D.snapshot?"session":"replay"));

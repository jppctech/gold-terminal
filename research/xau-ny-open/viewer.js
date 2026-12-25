'use strict'
const $=s=>document.getElementById(s)
const px=v=>Number(v).toFixed(2)
const money=v=>(v<0?'−':'+')+'$'+Math.abs(v).toFixed(2)
const tm=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5))
const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
const reversing=r=>r.best_mark_usd>=98.8&&r.result==='Stop'
const color={blue:'#5179bd',red:'#bc5146',green:'#188274',gold:'#af7924',ink:'#203b3b',gray:'#5d7073'}
const pretty=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
let selected='2026-01-05',matches=trades,zoom=false
function barSet(m,step){
 const out=[]
 for(const [min,o,h,l,c] of m){
   const t=Math.floor(min/step)*step
   let b=out.at(-1)
   if(!b||b[0]!==t){out.push([t,o,h,l,c]);continue}
   b[2]=Math.max(h,b[2]);b[3]=Math.min(l,b[3]);b[4]=c
 }
 return out.map(([t,...rest])=>[t,...rest.map(x=>x/100)])
}
function makeMenu(){
 const side=$('side').value,what=$('filter').value
 matches=trades.filter(p=>(side==='All'||p.side===side)&&(what==='All'||what===p.result||(what==='Turn'&&reversing(p))))
 $('date').innerHTML=matches.map(r=>`<option value="${r.date}">${pretty(r.date)}</option>`).join('')
 if(!matches.some(r=>r.date===selected))selected=matches[0].date
 $('date').value=selected
 render()
}
function render(){
 const r=matches.find(r=>r.date===selected),buy=r.side==='BUY',entry=tm(r.entry_ny),exit=tm(r.exit_ny)
 $('summary').innerHTML=`<em class="${buy?'green':'red'}">${r.side}</em><b class="${r.net_usd<0?'red':'green'}">${money(r.net_usd)}</b> ${({Target:'Target reached',Stop:'Stopped out',Time:'Session exit'})[r.result]} <span> · &nbsp; ${matches.indexOf(r)+1} / ${matches.length}</span>`
 $('all').setAttribute('aria-pressed',String(!zoom))
 $('zoom').setAttribute('aria-pressed',String(zoom))
 const block=(a,b,c)=>`<div><span>${a}</span><strong>${b}</strong><label>${c}</label></div>`
 $('meta').innerHTML=[
 block('Range',px(r.or_high),px(r.or_low)+' low'),
 block('M5 close',r.break_ny,px(r.break_close)),
 block('M1 touch',r.touch_ny,buy?'Demand':'Supply'),
 block('Entry',px(r.entry),r.entry_ny.slice(0,8)),
 block('Stop',px(r.stop),'$'+px(r.plan_risk_usd)+' risk'),
 block('Target',px(r.target),r.planned_R.toFixed(2)+'R planned')].join('')
 const best=(r.best_mark_usd+1.2)/10
 $('explain').innerHTML=`<strong>${r.side==='BUY'?'Demand':'Supply'} confirmed at ${r.zone_known_ny.slice(-5)}.</strong> The zone spanned ${px(Math.min(r.zone_front,r.zone_far))}–${px(Math.max(r.zone_front,r.zone_far))}. The nearest opposing zone was confirmed on ${r.opponent_known_ny.slice(0,10)} at ${r.opponent_known_ny.slice(-5)}. The planned move was $${px(r.objective)}. ${best<=0?'There was no positive excursion.':'Price moved as much as $'+px(best)+' in favor before exit.'} <strong>Exit at ${r.exit_ny.slice(0,8)} for ${px(r.exit)}.</strong> ${r.max_silence_ms>60000?'A gap between successive quotes exceeded 60 seconds. ':''}Times are New York local. Charts show bid candles, including the rest of the exit candle. The order prices above include spread where applicable.`
 const plot=$('plot'),tip=$('hover')
 tip.hidden=true
 const w=plot.clientWidth||1000,h=plot.clientHeight||430,small=w<540,step=zoom?1:5
 const left=zoom?Math.max(570,tm(r.touch_ny)-17):570
 const right=zoom?Math.min(entry+19,r.m.at(-1)[0]+1):Math.min(r.m.at(-1)[0]+1,Math.max(630,Math.ceil((exit+13)/5)*5))
 const series=barSet(r.m,step).filter(b=>b[0]>=left&&b[0]<right)
 const brk=tm(r.break_ny),known=tm(r.zone_known_ny.slice(-5))
 const a0=small?4:8,a1=w-(small?53:73),y0=29,y1=h-32
 const X=t=>a0+(a1-a0)*(t-left)/(right-left)
 const stepw=X(left+step)-X(left)
 let low=Math.min(...series.map(b=>b[3]),r.zone_far,r.stop_bid,r.entry)
 let high=Math.max(...series.map(b=>b[2]),r.zone_far,r.stop_bid,r.entry)
 if(!zoom){low=Math.min(low,r.or_low);high=Math.max(high,r.or_high)}
 let extent=high-low
 if(!zoom&&r.target_bid>low-extent*.7&&r.target_bid<high+extent*.7){
  low=Math.min(low,r.target_bid);high=Math.max(high,r.target_bid)
 }
 const pad=(high-low)*.11||1
 low-=pad;high+=pad
 const Y=p=>y1-(y1-y0)*(p-low)/(high-low)
 const inY=p=>p>=low&&p<=high
 const line=(x,y,x2,y2,c,thick=1,pattern='')=>`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${thick}" stroke-dasharray="${pattern}"/>`
 const txt=(x,y,s,c=color.gray,anchor='start',size=small?10:11,weight=480)=>`<text x="${x}" y="${y}" fill="${c}" font-weight="${weight}" text-anchor="${anchor}" font-size="${size}">${s}</text>`
 const rect=(x,y,width,height,fill,op=1)=>`<rect x="${x}" y="${y}" width="${Math.max(0,width)}" height="${Math.max(0,height)}" fill="${fill}" opacity="${op}"/>`
 const band=(t1,t2,p,q,c,op)=>rect(X(t1),Y(Math.max(p,q)),X(t2)-X(t1),Math.abs(Y(q)-Y(p)),c,op)
 const visEnd=Math.min(exit+1,right)
 let out=`<defs><clipPath id="chart-area"><rect x="${a0}" y="${y0}" width="${a1-a0}" height="${y1-y0}"/></clipPath></defs>`
 const skip=zoom?(small?10:5):(right-left>210?(small?90:45):right-left>120?(small?60:30):(small?30:15))
 for(let k=0;k<=6;k++){
    const p=low+k*(high-low)/6, y=Y(p)
    out+=line(a0,y,a1,y,'#e7eceb')+txt(a1+6,y+4,px(p))
 }
 for(let m=Math.ceil(left/skip)*skip;m<right;m+=skip){
   const x=X(m)
   out+=line(x,y0,x,y1,'#eef1ef')+txt(x,y1+19,hm(m),color.gray,x<22?'start':'middle')
 }
 out+=txt(w-3,y1+19,'NY',color.gray,'end')
 out+=`<g clip-path="url(#chart-area)">`
 if(!zoom)out+=band(570,585,r.or_high,r.or_low,color.blue,.13)
 for(const p of [r.or_high,r.or_low])out+=line(X(585),Y(p),a1,Y(p),color.blue,1.2,'5 4')
 out+=band(known,entry+step,r.zone_front,r.zone_far,color.gold,.19)
 out+=line(X(known),Y(r.zone_front),X(entry+step),Y(r.zone_front),color.gold,1.4)
 const from=r.opponent_known_ny.startsWith(r.date)?tm(r.opponent_known_ny.slice(-5)):left
 out+=band(from,visEnd,r.target_bid,r.target_far,color.green,.12)
 out+=line(X(from),Y(r.target_bid),X(visEnd),Y(r.target_bid),color.green,1.45,'5 3')
 out+=line(X(entry),Y(r.stop_bid),X(visEnd),Y(r.stop_bid),color.red,1.65,'5 3')
 out+=line(X(entry),Y(r.entry),X(visEnd),Y(r.entry),color.ink,1.1,'3 3')
 if(brk>=left)out+=line(X(brk),y0,X(brk),y1,color.blue,1,'3 4')
 if(zoom)out+=rect(X(tm(r.touch_ny)),y0,stepw,y1-y0,color.gold,.09)
 for(const [t,o,H,L,c] of series){
   const x=X(t+step/2),cw=Math.max(1.3,Math.min(21,stepw*.65)),fill=c>=o?'#228b7b':'#d96757'
   out+=line(x,Y(H),x,Y(L),fill,small?1:1.15)
   out+=rect(x-cw/2,Y(Math.max(o,c)),cw,Math.max(1,Math.abs(Y(c)-Y(o))),fill)
 }
 const dot=(x,y,c)=>`<circle cx="${x}" cy="${y}" r="5" fill="${c}" stroke="white" stroke-width="1.7"/>`
 if(brk>=left)out+=dot(X(brk-2.5),Y(r.break_close),color.blue)
 out+=dot(X(entry),Y(r.entry),color.ink)
 if(exit<right)out+=dot(X(exit+Number(r.exit_ny.slice(6))/60),Y(r.exit),r.net_usd>0?color.green:color.red)
 out+='</g>'
 out+=txt(a0,16,zoom?'1m  ·  '+r.touch_ny+' retest':'5m  ·  '+r.break_ny+' close',zoom?color.gold:color.blue,'start',11,620)
 if(!zoom||!inY(r.target_bid))out+=txt(a1,16,(inY(r.target_bid)?'Target ':r.target_bid>high?'↑ Target ':'↓ Target ')+px(r.target_bid),color.green,'end',11,620)
 plot.innerHTML=out+`<line id="cursor" stroke="#738784" y1="${y0}" y2="${y1}" stroke-dasharray="2 3" visibility="hidden"/>`
 plot.setAttribute('aria-label',pretty(r.date)+', '+r.side+', '+(zoom?'one':'five')+' minute bars, '+r.result+' at '+r.exit_ny.slice(0,8))
 const leave=()=>{tip.hidden=true;$('cursor').setAttribute('visibility','hidden')}
 plot.onpointerleave=leave
 plot.onpointermove=ev=>{
    const x=ev.clientX-plot.getBoundingClientRect().left
    const i=series.find(b=>x>=X(b[0])&&x<X(b[0]+step))
    if(!i){leave();return}
    const [t,o,H,L,c]=i
    const cur=$('cursor')
    cur.setAttribute('x1',X(t+step/2));cur.setAttribute('x2',X(t+step/2));cur.setAttribute('visibility','visible')
    tip.style.left=x>w*.52?'6px':'auto';tip.style.right=x>w*.52?'auto':'6px'
    tip.innerHTML=`<b>${hm(t)} NY</b><br>O ${px(o)} · H ${px(H)}<br>L ${px(L)} · C ${px(c)}`
    tip.hidden=false
 }
}
for(const k of ['side','filter'])$(k).onchange=makeMenu
$('date').onchange=e=>{selected=e.target.value;render()}
const move=delta=>{
 selected=matches[(matches.findIndex(r=>r.date===selected)+delta+matches.length)%matches.length].date
 $('date').value=selected;render()
}
$('next').onclick=()=>move(1)
$('back').onclick=()=>move(-1)
$('zoom').onclick=()=>{zoom=true;render()}
$('all').onclick=()=>{zoom=false;render()}
$('turn').onclick=()=>{$('filter').value='Turn';$('side').value='All';zoom=false;makeMenu();$('review').scrollIntoView()}
window.addEventListener('resize',()=>requestAnimationFrame(render))
makeMenu()

const $=id=>document.getElementById(id), money=(v,p=2)=>(v<0?'−':'')+'$'+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:p,maximumFractionDigits:p})
const tone=v=>v<0?'negative':'positive', usd=v=>'<span class="'+tone(v)+'">'+money(v)+'</span>'
const pct=v=>v.toFixed(2)+'%', cell=(a,b)=>'<span>'+a+'<strong>'+b+'</strong></span>'
const row=(a,b,color)=>'<div class="line"><span>'+(color?'<i style="background:'+color+'"></i>':'')+a+'</span><b>'+b+'</b></div>'
let scope='test', choice=0
const prices=t=>t.filter(v=>scope==='full'||v.entry>='2025')
function curve(){
 const box=$('curve'),w=box.clientWidth,h=box.clientHeight,l=52,r=w-9,b=h-24
 const arrays=['base','stress'].map(k=>{let v=0;return prices(D[k].trades).map(t=>[Date.parse(t.exit.replace(' ','T')+'Z'),v+=t.net])})
 const values=arrays.flat().map(p=>p[1]),max=Math.max(...values,0),min=Math.min(...values,0)
 const step=Math.ceil((max-min)/5/100)*100,lo=Math.floor(min/step)*step,hi=Math.ceil(max/step)*step
 const from=Date.UTC(scope==='test'?2025:2004,0),to=Date.UTC(2026,11,16)
 const X=t=>l+(t-from)/(to-from)*(r-l),Y=v=>5+(hi-v)/(hi-lo)*(b-6)
 let s='<defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="#6454e7" stop-opacity=".19"/><stop offset="1" stop-color="#6454e7" stop-opacity=".01"/></linearGradient></defs>'
 for(let v=lo;v<=hi;v+=step) s+=`<path d="M${l} ${Y(v)}H${r}" stroke="${v?'#e8ebf4':'#96a2bb'}"/><text x="${l-7}" y="${Y(v)+4}" text-anchor="end">${v}</text>`
 const dates=scope==='test'?['2025-01','2025-07','2026-01','2026-07']:['2004-01','2010-01','2016-01','2022-01']
 dates.forEach(k=>{const time=Date.parse(k+'-01');s+=`<text x="${X(time)}" y="${h-4}">${scope==='test'?(k.endsWith('01')?'Jan ':'Jul ')+k.slice(2,4):k.slice(0,4)}</text>`})
 const color=['#5146d9','#be582d']
 arrays.forEach((a,i)=>{
  let points='M'+l+' '+Y(0)+a.map(([t,v])=>' H'+X(t)+' V'+Y(v)).join('')+' H'+r
  if(!i)s+=`<path d="${points} V${b} H${l}Z" fill="url(#area)"/>`
  s+=`<path d="${points}" stroke="${color[i]}" stroke-linejoin="round" stroke-width="${i?1.5:2}" fill="none"/><circle cx="${r}" cy="${Y(a.at(-1)[1])}" r="3.5" fill="${color[i]}"/>`
 })
 box.innerHTML=`<svg role="img" aria-label="Cumulative closed profit under two cost scenarios" viewBox="0 0 ${w} ${h}">${s}<g id="cursor"/></svg>`
 box.onpointermove=e=>{
  const pos=Math.max(l,Math.min(r,e.clientX-box.getBoundingClientRect().left)),time=from+(pos-l)/(r-l)*(to-from)
  const date=new Date(time).toISOString().slice(0,10),p=Math.max(0,Math.min(w-141,pos+10))
  const v=arrays.map(a=>a.findLast(x=>x[0]<=time)?.[1]||0)
  $('cursor').innerHTML=`<path d="M${pos} 2V${b}" stroke="#697496" stroke-dasharray="4 3"/><g transform="translate(${p},5)"><rect width="140" height="74" fill="#18213a" rx="7"/><text x="10" y="19" style="fill:white">${date}</text><text x="10" y="41" style="fill:#d0caff">Base ${money(v[0])}</text><text x="10" y="60" style="fill:#ffc8a4">Higher ${money(v[1])}</text></g>`
 }
 box.onpointerleave=()=>{$('cursor').innerHTML=''}
}
function overview(){
 const a=D.base[scope],b=D.stress[scope]
 $('total').innerHTML=usd(a.profit)
 $('period').textContent=(scope==='test'?'2025–26':'2004–26')+' · '+money(a.avg,3)+' per trade · '+money(b.profit)+' at higher costs'
 $('sample').textContent=a.signal_days+' active days'
 $('n').textContent=a.n+' trades'
 const p=[['Full target',a.target,'#098776'],['Stop loss',a.stopped,'#ce4860'],['Timed exit',a.timed,'#929db7']]
 $('bar').innerHTML=p.map(([k,v,c])=>`<div style="width:${v/a.n*100}%;background:${c}"></div>`).join('')
 $('parts').innerHTML=p.map(([k,v,c])=>row(k,v+' · '+pct(100*v/a.n),c)).join('')
 $('metrics').innerHTML=cell('Profitable trades',pct(a.win))+cell('Profit factor',a.pf.toFixed(3))+cell('Max drawdown',pct(a.dd_pct))+cell('Worst day',pct(a.daily_pct))
 $('outnote').textContent=a.timeout_wins+' timed exits made a profit without hitting the target. The longest losing streak was '+a.streak+' trades.'
 curve()
}
const trades=D.review
const q=D.rebook.same_rules, cap=D.rebook.cap_at_open
$('tickStats').innerHTML=cell('Quote trades',q.n)+cell('Net P/L',money(q.net))+cell('Profitable trades',pct(q.win))+cell('Worst day',pct(q.daily))+cell('Max drawdown',pct(q.dd))
$('tickNote').textContent='An additional check skipped actual opening spreads above $0.50. This left '+cap.n+' trades and '+money(cap.net)+' net. That filter was tested after viewing the results and has no separate validation.'
const examples=[['Largest stop overrun','2026-04-22 15:50'],['Target became a stop','2026-10-14 15:35'],['Stop became a target','2026-06-24 14:05'],['No tick history','2025-01-02 16:15']]
$('trade').innerHTML=trades.map((t,i)=>`<option value="${i}">${t.entry.slice(0,16)} · ${t.side}</option>`).join('')
$('jump').innerHTML=examples.map(([title,key])=>`<button data-i="${trades.findIndex(t=>t.entry.startsWith(key))}">${title}</button>`).join('')
function replay(i){
 choice=(i+trades.length)%trades.length
 $('trade').value=choice
 const t=trades[choice],a=t.bars,m=t.status==='Matched'
 for(const b of $('jump').children)b.setAttribute('aria-pressed',Number(b.dataset.i)===choice)
 $('tradeLabel').innerHTML=`<h3>${t.side} · ${t.entry.slice(0,16)}</h3><span>${t.why} · ${usd(t.net)}</span>`
 const w=$('candles').clientWidth,h=$('candles').clientHeight,r=w-(w<480?86:107),b=h-24
 const lo=Math.min(t.edge,t.stop,t.target,...a.map(z=>z[3])),hi=Math.max(t.edge,t.stop,t.target,...a.map(z=>z[2]))
 const x=v=>6+(v+150)/280*(r-8),y=v=>12+(hi-v)/(hi-lo)*(b-28)
 let s=`<rect x="${x(0)}" y="0" width="${x(t.minutes)-x(0)}" height="${b}" fill="#f0efff"/><path d="M${x(0)} 0V${b}" stroke="#6b5adb" stroke-dasharray="4 3"/>`
 for(let k=-120;k<=120;k+=w<430?60:30) s+=`<text text-anchor="middle" x="${x(k)}" y="${h-5}">${k>0?'+':''}${k}</text>`
 for(const [j,o,hi,lo,c] of a){
  const col=c>=o?'#078876':'#ca415c',bw=Math.max(1.5,r/78)
  s+=`<g fill="${col}"><title>${j} min · O ${o} H ${hi} L ${lo} C ${c}</title><path d="M${x(j)} ${y(hi)}V${y(lo)}" stroke="${col}"/><rect x="${x(j)-bw/2}" y="${Math.min(y(o),y(c))}" width="${bw}" height="${Math.max(1,Math.abs(y(o)-y(c)))}"/></g>`
 }
 const labels=[['TP',t.target,'#007565'],['SL',t.stop,'#b52e49'],['Fill',t.fill,'#4634b9']].sort((a,b)=>y(a[1])-y(b[1]))
 let last=-12
 for(const [title,v,col] of labels){
  last=Math.max(y(v),last+16)
  s+=`<path d="M${x(0)} ${y(v)}H${r}L${r+4} ${last}" stroke="${col}" stroke-dasharray="3 2" fill="none"/><text x="${r+6}" y="${last+4}" style="fill:${col};font-weight:600">${title} ${v.toFixed(2)}</text>`
 }
 s+=`<path d="M3 ${y(t.edge)}H${x(0)}" stroke="#aa761f" stroke-dasharray="5 3"/><circle cx="${x(0)}" cy="${y(t.fill)}" r="4" fill="#5445d1" stroke="white"/><circle cx="${x(t.minutes)}" cy="${y(t.out)}" r="4" fill="#18213a" stroke="white"/>`
 $('candles').innerHTML=`<svg role="img" aria-label="Five-minute candles around the trade with take profit, stop and entry" viewBox="0 0 ${w} ${h}">${s}</svg>`
 $('quote').innerHTML='<h3>Execution comparison</h3>'+row('Range edge · gold line',t.edge.toFixed(2))+row('Candle model',usd(t.net))+row('Tick replay',m?usd(t.tick_net):'Unavailable')+
 (m?row('Difference',usd(t.delta))+row('Opening spread',money(t.spread_tick))+row('Quote exit',t.exit_type+' · '+Math.round(t.seconds)+' sec')+row('Quotes through exit',t.quotes.toLocaleString())+
 '<p>'+(t.exit_type!==t.why?'The candle and quote paths gave different exit types. ':'')+(t.overrun>0?'The first executable quote was '+money(t.overrun)+' past the planned stop.':'Bid counts and all four minute prices matched through the exit minute.')+'</p>':'<p>No quote window was returned. The candle result stands alone.</p>')
}
function simulation(){
 const k=$('size').value,s=D.base.sizes[k],v=s.windows
 $('sim').innerHTML=cell('Profit goal',money(Number(k)*.08,0))+cell('Goal reached',v.reached+' / '+v.tries)+cell('Limit breached',v.breach+' / '+v.tries)+cell('Worst day',pct(s.daily_pct))+cell('Max drawdown',pct(s.dd_pct))
 $('scenarioNote').textContent='At '+money(Number(k),0)+', '+(v.tries-v.reached-v.breach)+' windows ended without reaching either boundary. The full final test took '+s.n+' trades and closed at '+money(s.profit)+' net.'
}
function matrix(){
 $('ranking').innerHTML=D.models.filter(t=>$('filter').value==='All setups'||t.family===$('filter').value).map(t=>`<tr><td>${t.family}</td><td>${t.mode}</td><td>${('0'+t.hour).slice(-2)}:00</td><td>${money(t.tp/100)}</td><td>${usd(t.dev_avg)}</td><td>${usd(t.val_avg)}</td><td>${usd(t.stress_avg)}</td><td>${pct(t.val_win)}</td><td>${pct(t.val_hit)}</td><td>${t.val_n}</td></tr>`).join('')
}
$('size').innerHTML=Object.keys(D.base.sizes).map(k=>`<option value="${k}">${money(Number(k),0)}</option>`).join('')
$('size').value='10000'
$('size').onchange=simulation
$('filter').innerHTML=['All setups',...new Set(D.models.map(t=>t.family).sort())].map(k=>'<option>'+k+'</option>').join('')
$('filter').onchange=matrix
$('scope').onclick=e=>{if(!e.target.dataset.v)return;scope=e.target.dataset.v;for(const b of $('scope').children)b.setAttribute('aria-pressed',b===e.target);overview()}
$('jump').onclick=e=>{if(e.target.dataset.i)replay(Number(e.target.dataset.i))}
$('prev').onclick=()=>replay(choice-1)
$('next').onclick=()=>replay(choice+1)
$('trade').onchange=e=>replay(Number(e.target.value))
$('export').onclick=()=>{
 const ts=prices(D.base.trades),csv=[Object.keys(ts[0]).join(','),...ts.map(t=>Object.values(t).join(','))].join('\r\n')
 const a=document.createElement('a');a.download='XAUUSD-'+scope+'-base.csv'
 a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
window.addEventListener('resize',()=>{curve();replay(choice)})
overview();replay(Number($('jump').firstChild.dataset.i));simulation();matrix()

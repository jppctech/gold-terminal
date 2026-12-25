const by = id=>document.getElementById(id);
const num = n=>n.toLocaleString('en-US');
const signed = n=>(n>0?'+':'')+num(n);
const price = c=>(c/100).toFixed(2);
const range = r=>price(r.low)+'–'+price(r.high);
const clock = b=>String(Math.floor(b/2)).padStart(2,'0')+(b%2?':30':':00');
const dateLabel = day=>new Date(day.date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const color = v=>v<0?'#bc3958':v>0?'#087b70':'#71829c';
const add = (arr,key)=>arr.reduce((sum,v)=>sum+v[key],0);
const sum = key=>add(days,key);
const svg=by('plot');
const dates=by('dates');
dates.innerHTML=days.map((d,i)=>`<option value="${i}">${dateLabel(d)}</option>`).reverse().join('');
const line=(x,y,x2,y2,stroke,extra='')=>`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${stroke}" ${extra}/>`;
const rect=(x,y,w,h,fill,extra='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const label=(x,y,value,anchor='start',extra='')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" ${extra}>${value}</text>`;
const head=(x,y,v)=>label(x,y,v,'start','class="heading"');
const stat=(name,value)=>`<div><small>${name}</small><b>${value}</b></div>`;
const signedLabel=n=>`<span style="color:${color(n)}">${signed(n)}</span>`;
const values=items=>items.map(([key,v])=>`<span>${key} <b>${v}</b></span>`).join('');
function chart(){
  const selected=Number(dates.value), step=Number(by('width').value);
  const day=days[selected], bars=day.bars, n=bars.length;
  const profiles=days.map(d=>profile(d,step));
  const {rows,volume,time}=profiles[selected];
  const previous=profiles[selected-1];
  const events=reactions(day,previous);
  const ib=bars.slice(0,2);
  const totalDelta=day.up-day.down;
  by('stats').innerHTML=stat('Tick POC · row start',price(rows[volume.peak].low))+
    stat('Tick value area',range(volume))+stat('TPO peak · row start',price(rows[time.peak].low))+
    stat('Initial balance',price(Math.min(...ib.map(b=>b.l)))+'–'+price(Math.max(...ib.map(b=>b.h))))+
    stat('Bid updates',num(day.bids))+stat('Quote Δ',signedLabel(totalDelta));
  const x0=79,x1=685,top=53,bottom=481,dh=(bottom-top)/rows.length;
  const dx=(x1-x0)/n, x=i=>x0+dx*(i+.5), y=p=>bottom-dh*(p-rows[0].low)/step;
  const mid=i=>bottom-dh*(i+.5);
  const split=by('style').value==='time';
  const cumulative=by('lower').value==='sum';
  const peaks=[rows[volume.peak].ticks,rows[time.peak].tpo,Math.max(...rows.map(r=>Math.abs(r.delta)),1)];
  let html=head(16,28,'Bid price · 30m')+label(682,28,'Broker time','end')+
    head(711,28,'Tick profile')+label(905,28,num(peaks[0])+' max','end')+
    head(936,28,'TPO')+label(1168,28,peaks[1]+' of '+n+' blocks','end')+head(1194,28,'Quote Δ by price');
  for(const pos of [697,921,1180]) html+=line(pos,12,pos,610,'#e3e6ef');
  const grid=[100,200,500,1000,2000,5000].find(v=>v*dh/step>=33)||10000;
  for(let p=Math.ceil(rows[0].low/grid)*grid;p<rows.at(-1).high;p+=grid){
    html+=label(69,y(p)+4,price(p),'end')+line(x0,y(p),1345,y(p),'#edf0f6');
  }
  if(previous)for(const edge of [previous.volume.low,previous.volume.high]){
    if(y(edge)>top && y(edge)<bottom)
      html+=line(x0,y(edge),x1,y(edge),'#b87b13','stroke-dasharray="6 4" stroke-width="1.4"');
  }
  const paint=(i,a)=>i===a.peak?'#514bc5':i>=a.bottom&&i<=a.top?'#9996e7':'#d6d9f2';
  const tile=226/(split?n:peaks[1]), rowH=Math.max(dh*.8,dh-1);
  rows.forEach((r,i)=>{
    const Y=mid(i)-rowH/2;
    html+=rect(711,Y,194*r.ticks/peaks[0],rowH,paint(i,volume));
    r.blocks.forEach((k,j)=>{
      const X=936+(split?k:j)*tile;
      html+=rect(X,Y,tile-.65,rowH,paint(i,time));
      if(tile>7.5&&rowH>8.5)
        html+=label(X+tile/2,Y+rowH/2+2.9,alphabet[k],'middle','class="mono" style="font-size:8px;fill:'+(i===time.peak?'white':'#33356a')+'"');
    });
    const dw=71*r.delta/peaks[2];
    html+=rect(1268+Math.min(0,dw),Y,Math.abs(dw),rowH,color(r.delta));
  });
  html+=line(1268,top,1268,bottom,'#d2d8e6');
  const series=bars.map(b=>b.delta);
  if(cumulative) for(let i=1;i<n;i++) series[i]+=series[i-1];
  const limit=Math.max(1,...series.map(Math.abs)), dy=v=>549-37*v/limit;
  html+=line(x0,549,x1,549,'#d8deea')+label(69,519,'+'+num(limit),'end')+label(69,585,'−'+num(limit),'end');
  const path=[];
  bars.forEach((b,i)=>{
    const c=color(b.c-b.o), w=dx*.62;
    if(i%6===0) html+=line(x(i),top,x(i),590,'#e8ebf4')+label(x(i),608,clock(b.block),'middle');
    html+=line(x(i),y(b.h),x(i),y(b.l),c,'stroke-width="1.25"')+
      rect(x(i)-w/2,Math.min(y(b.o),y(b.c)),w,Math.max(1.2,Math.abs(y(b.o)-y(b.c))),c);
    const v=series[i];
    if(cumulative) path.push(x(i)+','+dy(v));
    else html+=rect(x(i)-w/2,Math.min(549,dy(v)),w,Math.abs(549-dy(v)),color(v));
  });
  if(cumulative) html+=`<polyline fill="none" stroke="#504ac7" stroke-width="2" points="${path.join(' ')}"/>`;
  html+=head(711,520,'Tick POC')+label(711,544,num(peaks[0])+' bid updates')+label(711,566,range(rows[volume.peak]))+
    head(936,520,'TPO value area')+label(936,544,range(time))+label(936,566,split?'Each column is 30 min':'One tile per 30 min block')+
    head(1194,520,'Bid changes')+label(1194,544,num(day.up)+' up')+label(1194,566,num(day.down)+' down')+label(1194,588,num(day.neutral)+' neutral');
  html+=`<g id="cursor" pointer-events="none"></g>`+rect(x0,top,1345-x0,535,'transparent','class="pick"');
  svg.innerHTML=html;
  let row=volume.peak,index=n-1;
  function inspect(r,k){
    row=Math.max(0,Math.min(r,rows.length-1));
    index=Math.max(0,Math.min(k,n-1));
    const a=rows[row], b=bars[index];
    by('cursor').innerHTML=rect(x0,mid(row)-dh/2,1345-x0,dh,'#5553ba','opacity=".09"')+
      line(x0,mid(row),1345,mid(row),'#686aa6','stroke-dasharray="3 4" opacity=".75"')+
      line(x(index),top,x(index),590,'#828caa','stroke-dasharray="4 5"');
    by('inspection').innerHTML=values([['Row',range(a)],['Updates',num(a.ticks)],['TPO',a.tpo+'/'+n],
      ['Row Δ',signedLabel(a.delta)],['Block',alphabet[index]+' · '+clock(b.block)],['Close',price(b.c)],['Block Δ',signedLabel(b.delta)]]);
  }
  function point(event){
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    if(p.x<x0||p.x>1345||p.y<top||p.y>590)return;
    const r=p.y<=bottom?Math.min(rows.length-1,Math.floor((bottom-p.y)/dh)):row;
    let i=p.x<x1?Math.floor((p.x-x0)/dx):index;
    if(p.x>=936 && p.x<1162 && p.y<=bottom) {
      const j=Math.floor((p.x-936)/tile);
      i=split?j:rows[r].blocks[j]??index;
    }
    inspect(r,i);
  }
  svg.onpointermove=point;
  svg.onpointerdown=point;
  svg.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    inspect(row+(e.key==='ArrowUp')-(e.key==='ArrowDown'),index+(e.key==='ArrowRight')-(e.key==='ArrowLeft'));
  };
  inspect(row,index);
  const all=days.flatMap((day,i)=>reactions(day,profiles[i-1])).filter(e=>e.follow!==null);
  by('sample').textContent='Across '+(days.length-1)+' sessions with prior levels, '+all.filter(e=>e.follow).length+' of '+all.length+' rejections saw next-block follow-through at this row width. These examples overlap.';
  by('events').innerHTML=events.map(e=>`<button type="button">${clock(bars[e.i].block)} · ${e.side}<b>${price(e.level)}</b><small>${e.follow===null?'Last block':e.follow?'Follow-through':'No follow-through'}</small></button>`).join('');
  by('eventNote').textContent=previous?'Choose a rejection to inspect its candle.':'The first day supplies the reference levels for the next session.';
  if(previous&&!events.length) by('eventNote').textContent='No qualifying rejections. Prior tick value area '+range(previous.volume)+'.';
  const buttons=[...by('events').children];
  buttons.forEach((button,j)=>button.onclick=()=>{
    buttons.forEach(b=>b.classList.toggle('on',b===button));
    const e=events[j], b=bars[e.i], next=bars[e.i+1], lower=e.side==='lower';
    inspect(Math.floor((e.level-rows[0].low)/step),e.i);
    by('eventNote').textContent='Price reached '+price(lower?b.l:b.h)+' and closed at '+price(b.c)+' with quote Δ '+signed(b.delta)+'. '+
      (next?'The next close was '+price(next.c)+'. Follow-through required a close '+(lower?'above '+price(b.h):'below '+price(b.l)) +'.':'There is no next block in this session.');
  });
}
function auditRow(name,d){
  return '<tr>'+[name,num(d.all),num(d.askOnly),num(d.bids),num(d.minuteTicks),num(d.trades),num(d.buy)+' / '+num(d.sell),signedLabel(d.up-d.down)].map(v=>'<td>'+v+'</td>').join('')+'</tr>';
}
by('feed').innerHTML=days.map(d=>auditRow(dateLabel(d),d)).join('');
by('totals').innerHTML=auditRow('Total',Object.fromEntries(Object.keys(days[0]).filter(k=>typeof days[0][k]==='number').map(k=>[k,sum(k)])));
by('quality').textContent='Checked '+num(sum('minutes'))+' one-minute bars. Bid update counts differed in '+sum('m1CountMismatch')+' bars. Open, high, low or close differed in '+sum('m1PriceMismatch')+' bars. '+num(sum('sameMs'))+' extra bid updates shared a millisecond with another update.';
by('footprint').textContent='Tickspire’s existing footprint estimates buy and sell counts from candle shape. On these '+audit.blocks+' half-hour candles its cells total '+num(audit.assigned)+' against '+num(audit.updates)+' observed bid updates. Its sign differs from quote Δ in '+audit.opposite+' candles. The feed provides no executed buy or sell volumes to validate either direction.';
document.querySelectorAll('select').forEach(el=>el.addEventListener('change',chart));
chart();

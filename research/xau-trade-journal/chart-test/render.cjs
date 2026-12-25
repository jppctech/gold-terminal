// Draw directly from the replay OHLC data. Chart x positions are bar times in IST.
const sharp = require('sharp')
const fs = require('node:fs')
const cases = JSON.parse(fs.readFileSync(0, 'utf8'))
const ink = '#14283d', muted = '#52677d', faint = '#dce5ee', supply = '#8040b8'
const blue = '#1957c7', green = '#00735c', red = '#b52e46', amber = '#945005'
const up = '#008c79', down = '#df475c'
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const rect = (x,y,w,h,fill,r=0,extras='') => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" '+extras+'/>'
function line(x,y,x2,y2,stroke,w=1,dash='',opacity=1) {
  return '<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="'+stroke+'" stroke-width="'+w+'" opacity="'+opacity+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>'
}
function txt(x,y,body,size=20,color=ink,bold=false,align='start',spacing=0) {
  return '<text x="'+x+'" y="'+y+'" text-anchor="'+align+'" font-family="Arial" font-size="'+size+'" font-weight="'+(bold?'bold':'normal')+'" fill="'+color+'" letter-spacing="'+spacing+'">'+escape(body)+'</text>'
}
function circle(x,y,r,fill,stroke,w) {
  return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+w+'"/>'
}
function path(points,color,w,fill='none',dash='') {
  return '<path d="'+points+'" stroke-linejoin="round" stroke-linecap="round" stroke="'+color+'" stroke-width="'+w+'" fill="'+fill+'" stroke-dasharray="'+dash+'"/>'
}
function tri(x,y,s,dir,color) {
  return path('M'+x+' '+y+' l'+(-s)+' '+(-s*1.5*dir)+' h'+2*s+' Z','#fff',1.8,color)
}
function arrow(x,y,isLong,col) {
  const d=isLong?-1:1
  return path('M'+x+' '+(y-12*d)+' v'+24*d+' m-9 '+(-9*d)+' l9 '+(9*d)+' l9 '+(-9*d),col,4)
}
const zoneName = a => a.side===1 ? 'DEMAND' : 'SUPPLY'
const range = a => a.zone_low+' – '+a.zone_high
function day(a) {
  const [year,mo,date] = a.date.split('-')
  return Number(date)+' '+(mo==='10'?'Oct':'Nov')+' '+year
}
function candle(bar,x,Y,w,stroke=1.65) {
  const [t,hm,o,h,l,c]=bar
  const color=c>=o?up:down
  const body=Math.max(2, Math.abs(Y(o)-Y(c)))
  return line(x,Y(h),x,Y(l),color,stroke)+rect(x-w/2,(Y(o)+Y(c)-body)/2,w,body,color,0.6)
}
function band(left,right,top,bottom,color,opacity,weight=2) {
  return rect(left,top,right-left,bottom-top,color,0,'fill-opacity="'+opacity+'" stroke="'+color+'" stroke-width="'+weight+'"')
}
function chart(a,small=false) {
  const id=(small?'p':'c')+a.id
  const L=small?25:94, R=small?915:1155, T=small?130:163, B=small?435:668
  const W=R-L, H=B-T, n=a.chart.length, step=W/(n+1)
  const X=i=>L+step*(i+1)
  // Keep all prices at their own height, including sweeps beyond a frozen zone.
  const low=Math.min(+a.sl,+a.tp,a.targetEdge,...a.chart.map(b=>b[4]))
  const high=Math.max(+a.sl,+a.tp,a.targetEdge,...a.chart.map(b=>b[3]))
  const pad=(high-low)*(small?0.105:0.10)
  const min=low-pad, max=high+pad
  const Y=p=>T+(max-p)*H/(max-min)
  const place=t=>{
    if(t<a.chart[0][0]) return L
    const i=a.chart.findLastIndex(b=>b[0]<=t)
    return X(i)+step*((t-a.chart[i][0])/300-0.5)
  }
  const center=t=>t<a.chart[0][0]?L:X(a.chart.findIndex(b=>b[0]===t))
  const ox=center(a.anchor), cx=center(a.setup), ex=place(a.signal), fx=place(a.finish)
  const ey=Y(a.entry), sy=Y(a.sl), ty=Y(a.tp), by=Y(a.targetEdge)
  const isLong=a.side>0
  const zy=Y(isLong?a.zone_low:a.zone_high), cy=Y(isLong?a.M5_low:a.M5_high)
  let out=rect(L,T,W,H,'#f9fbfe',4)
  const tick=[1,2,2.5,4,5,8,10,15,20].find(v=>(max-min)/v<=(small?6:9))
  for(let p=Math.ceil(min/tick)*tick;p<=max;p+=tick){
    out+=line(L,Y(p),R,Y(p),faint,1.1)
    if(!small)out+=txt(L-13,Y(p)+6,p.toFixed(Number.isInteger(tick)?0:1),16,muted,false,'end')
  }
  const gap=a.chart.findIndex((b,i)=>i && b[0]-a.chart[i-1][0]>300)
  let last=L-100
  for(const [i,b] of a.chart.entries()){
    const x=X(i)
    if(b[1].endsWith(':00') && x>last+89 && x>=L+20 && x<R-22) {
      out+=line(x,T,x,B,'#e0e8f0',1)
      if(!small)out+=txt(x,B+26,b[1],16,muted,false,'middle')
      last=x
    }
  }
  if(gap>0) {
    const x=X(gap)-step/2
    out+=line(x,T,x,B,muted,1.5,'5 6')
    out+=rect(x-82,T+6,164,30,'#e5ebf3',7)
    out+=txt(x,T+27,'WEEKEND GAP',15,muted,true,'middle',0.7)
  }
  // The opposing swing is already on the left when confirmation happens.
  const tx=Math.max(L,center(a.targetFrom)-step/2)
  out+=band(tx,R,Math.min(ty,by),Math.max(ty,by),'#387798',0.065,1.25)
  out+=band(Math.max(L,ox-step*.6),ex,Y(a.zone_high),Y(a.zone_low),supply,.22,small?2.5:2.2)
  out+=rect(ex,Math.min(sy,ey),fx-ex,Math.abs(sy-ey),'#ec4d5f',0,'opacity=".22"')
  out+=rect(ex,Math.min(ty,ey),fx-ex,Math.abs(ty-ey),'#0aad91',0,'opacity=".22"')
  out+=line(ex,T,ex,B,blue,1.6,'4 5',.62)
  out+=line(ex,sy,fx,sy,red,2.2)+line(ex,ty,fx,ty,green,2.2)
  out+=line(ex,ey,fx,ty,green,1.6,'5 6',.68)
  const bw=Math.min(small?14:19,step*.68)
  for(const [i,b] of a.chart.entries()) out+=candle(b,X(i),Y,bw,Math.max(1.2,bw*.16))
  // Use a triangle for the source, a ring on the test wick and a filled entry dot.
  if(ox>L)out+=tri(ox,zy+5*a.side,small?9:8,-a.side,supply)
  out+=circle(cx,cy,small?10:10,'none','#fff',5)+circle(cx,cy,10,'none',supply,3)
  for(const [val,y,col,label] of [[a.sl,sy,red,'SL'],[a.entry,ey,blue,'ENTRY'],[a.tp,ty,green,'TP']]){
    const start=label==='TP'?tx:ex
    out+=line(start,y,small?R:R+17,y,col,label==='ENTRY'?2.5:2,label==='ENTRY'?'':'7 4')
    if(!small) {
      out+=rect(R+17,y-25,235,50,col,8)
      out+=txt(R+32,y+7,label,19,'#fff',true)
      out+=txt(R+235,y+9,val,27,'#fff',true,'end')
    }
  }
  out+=circle(ex,ey,small?8:8.5,blue,'#fff',3)
  out+=circle(fx,a.first_level==='TP'?ty:sy,7.5,a.first_level==='TP'?green:red,'#fff',3)
  if (small) {
    const y=isLong?ey-20:ey+20
    out+=arrow(Math.min(ex+18,R-13),y,isLong,blue)
  }
  return out
}
function micro(a) {
  const left=41, w=390, top=807, bot=945
  const lo=Math.min(...a.micro.map(m=>m[4])),hi=Math.max(...a.micro.map(m=>m[3]))
  const Y=p=>bot-(p-lo)*(bot-top)/(hi-lo)
  const n=a.micro.length, dx=Math.min(64,(w-32)/n), x=i=>left+w/2+(i-(n-1)/2)*dx
  let s=rect(left,793,w,189,'#f4f7fc',12)
  s+=rect(x(n-1)-dx*.46,798,dx*.92,178,'#dce9ff',6)
  for(const [i,b] of a.micro.entries()){
    s+=candle(b,x(i),Y,Math.min(26,dx*.55),2.1)
    s+=txt(x(i),970,i+1,16,i===n-1?blue:muted,true,'middle')
  }
  s+=line(x(n-2)-dx*.43,Y(a.prior_extreme),x(n-1)+dx*.43,Y(a.prior_extreme),ink,1.8,'5 3')
  s+=circle(x(n-1),Y(a.M1_close),5.7,blue,'#fff',2)
  return s
}
function full(a){
  const buy=a.side>0, skip=a.limits==='Skip', col=skip?amber:buy?green:red
  let s=rect(0,0,1440,1070,'#fff')
  s+=rect(34,26,72,63,ink,10)+txt(70,68,a.id,28,'#fff',true,'middle')
  s+=rect(119,26,181,63,col,10)+arrow(144,57,buy,'#fff')
  s+=txt(165,68,skip?'SKIP':a.direction,30,'#fff',true)
  s+=txt(323,68,a.title,38,ink,true)
  s+=txt(1403,48,'XAUUSD   /   5 MIN',19,ink,true,'end',1.1)
  s+=txt(1403,81,day(a)+'   ·   IST',21,muted,false,'end')
  s+=rect(36,111,20,20,supply,4)
  s+=txt(69,129,zoneName(a)+'   '+range(a),23,supply,true)
  s+=txt(508,129,'5m test   '+a.M5_open+' – '+a.M5_finished,22,muted,true)
  s+=txt(887,129,'1m confirmation   '+a.confirmed,22,blue,true)
  s+=chart(a)
  s+=txt(1190,694,'IST',15,muted,true,'end')
  s+=tri(1198,118,8,-1,supply)+txt(1216,128,'Origin',16,muted,true)
  s+=circle(1308,122,7,'none',supply,2.5)+txt(1326,128,'Test',16,muted,true)
  s+=line(36,720,1404,720,faint,2)
  s+=txt(42,764,'1m candles after '+a.M5_finished,25,ink,true)
  s+=micro(a)
  s+=txt(471,764,'THE 5-MINUTE TEST',18,supply,true,'start',1.4)
  s+=txt(471,800,a.note,24,ink,true)
  s+=txt(471,834,a.rationale,23,muted)
  s+=txt(471,890,'THE 1-MINUTE TRIGGER',18,blue,true,'start',1.4)
  const cmp=buy?'above the prior high of ':'below the prior low of '
  s+=txt(471,926,'Minute '+a.minute+' closed at '+a.M1_close+', '+cmp+a.prior_extreme+'.',23,ink,true)
  s+=txt(471,963,'First '+a.quote_side+' of '+a.entry+' at '+a.confirmed+'   ·   '+(skip?'Over $50 and below 2R':a.first_level+' crossed at '+a.result_time+' IST'),22,skip?amber:muted)
  s+=rect(0,1003,1440,67,ink)
  s+=txt(42,1046,'0.06 lots   ·   $'+a.risk_USD_006+' risk   ·   '+a.reward_R+'R',25,'#fff',true)
  s+=txt(1402,1045,'Quote replay   /   $2 stop buffer   /   Before fees and slippage',20,'#d7e5f4',false,'end')
  return s
}
function card(a) {
  let s=rect(0,0,940,557,'white',18)
  const isLong=a.side>0, col=isLong?green:red
  s+=txt(26,57,a.id,33,ink,true)
  s+=rect(83,17,166,53,col,9)+arrow(105,43,isLong,'white')+txt(126,54,a.direction,30,'white',true)
  s+=txt(269,54,a.title,31,ink,true)
  s+=txt(915,51,day(a).slice(0,-5),25,muted,true,'end')
  s+=txt(25,109,zoneName(a)+'   '+range(a),26,supply,true)
  s+=txt(915,108,a.confirmed+' IST    /    '+a.reward_R+'R',25,blue,true,'end')
  s+=chart(a,true)
  for(const [i,[label,value,color]] of [['ENTRY',a.entry,blue],['SL',a.sl,red],['TP',a.tp,green]].entries()){
    const x=25+i*301
    s+=rect(x,458,287,74,color,10,'fill-opacity=".075"')
    s+=txt(x+14,504,label,23,color,true)
    s+=txt(x+270,507,value,35,color,true,'end')
  }
  return s
}
function overview(){
  let s=rect(0,0,1952,1948,'#eaf0f6')
  s+=txt(31,68,'XAUUSD    /    Zone retests',50,ink,true)
  s+=txt(1918,64,'5m setup     +     1m confirmation      ·      2026',29,muted,true,'end')
  s+=tri(46,101,9,-1,supply)+txt(69,118,'Zone origin',25,muted)
  s+=circle(317,110,9,'none',supply,3)+txt(339,118,'5m test',25,muted)
  s+=circle(552,110,9,blue,'white',2)+txt(574,118,'Entry',25,muted)
  s+=line(726,110,776,110,red,4,'8 4')+txt(789,118,'Stop',25,muted)
  s+=circle(945,110,9,green,'white',2)+txt(967,118,'Target',25,muted)
  s+=txt(1918,118,'04 and 05 cover two turns on the same chart.',25,muted,false,'end')
  for(const [i,a] of cases.slice(0,6).entries()){
    s+='<g transform="translate('+(24+(i%2)*964)+' '+(149+Math.floor(i/2)*581)+')">'+card(a)+'</g>'
  }
  s+=txt(29,1921,'MT5 quote replay    /    First quote after confirmation    /    $2 beyond the zone or sweep    /    Before fees and slippage',25,muted)
  return s
}
function context() {
  let s=rect(0,0,1840,3170,'#eaf0f6')
  s+=txt(33,61,'XAUUSD   /   Where each setup formed',42,ink,true)
  s+=txt(1802,56,'5-minute bars   ·   IST   ·   2026',24,muted,true,'end')
  s+=txt(35,102,'Purple marks the original zone. Blue marks the confirmed entry. The pale blue band is the earlier swing used for TP.',24,muted)
  for(const [index,group] of [[0],[1],[2],[3,4],[5]].entries()){
    const a=cases[group[0]], rows=a.wide, clip='wide'+index
    const L=94, R=1766, T=group.length===2?115:82, B=530, W=R-L
    const dx=W/(rows.length+1), Y=p=>T+(a.ceiling-p)*(B-T)/(a.ceiling-a.floor)
    const X=i=>L+dx*(1+i)
    const time=t=>{const i=rows.findLastIndex(b=>b[0]<=t);return X(i)+((t-rows[i][0])/300-0.5)*dx}
    let f=rect(0,0,1792,580,'white',16)
    for(const [j,k] of group.entries()){
      const c=cases[k], y=(group.length===2?43:51)+j*44
      const col=c.side>0?green:red
      f+=txt(27,y,c.id+'   '+c.direction,27,col,true)
      f+=txt(221,y,day(c)+'   ·   '+c.confirmed,24,ink,true)
      f+=txt(527,y,zoneName(c)+'   '+range(c),23,supply,true)
      f+=txt(1010,y,'ENTRY   '+c.entry,24,blue,true)
      f+=txt(1311,y,'SL   '+c.sl,24,red,true)
      f+=txt(1575,y,'TP   '+c.tp,24,green,true)
    }
    f+=rect(L,T,W,B-T,'#fafbfd')
    for(let p=Math.ceil(a.floor/10)*10;p<a.ceiling;p+=10){
      f+=line(L,Y(p),R,Y(p),faint,1.2)+txt(L-13,Y(p)+6,p,18,muted,false,'end')
    }
    let last=-200
    for(const [i,[t,hm]] of rows.entries()){
      const x=X(i)
      if(hm.endsWith(':00') && x>last+110 && x<R-28){
        f+=line(x,T,x,B,faint,1.1)+txt(x,B+32,hm,19,muted,false,'middle')
        last=x
      }
      if(i>0 && t-rows[i-1][0]>300){
        f+=line(x-dx/2,T,x-dx/2,B,muted,1.5,'4 4')+txt(x-14,T+28,'WEEKEND',17,muted,true,'end')
      }
    }
    f+='<clipPath id="'+clip+'">'+rect(L,T,W,B-T,'white')+'</clipPath><g clip-path="url(#'+clip+')">'
    for(const k of group){
      const c=cases[k], sx=time(c.signal), fx=time(c.finish)
      const oy=Y(c.entry), ty=Y(c.tp), sy=Y(c.sl), ay=Y(c.targetEdge)
      f+=band(time(c.targetFrom),fx,Math.min(ty,ay),Math.max(ty,ay),'#4783aa',.10,1.4)
      f+=band(time(c.anchor),sx,Y(c.zone_high),Y(c.zone_low),supply,.27,2.3)
      f+=rect(sx,Math.min(oy,ty),fx-sx,Math.abs(oy-ty),'#00aa8d',0,'opacity=".26"')
      f+=rect(sx,Math.min(oy,sy),fx-sx,Math.abs(oy-sy),'#f35467',0,'opacity=".25"')
      f+=line(time(c.targetFrom),ty,fx,ty,green,2,'7 5')+line(sx,sy,fx,sy,red,3)
      f+=line(sx,oy,fx,oy,blue,3)+line(sx,oy,fx,ty,green,1.7,'5 5')
    }
    for(const [i,b] of rows.entries())f+=candle(b,X(i),Y,dx*.68,1.45)
    for(const k of group){
      const c=cases[k], x=time(c.signal), y=Y(c.entry)
      f+=circle(x,y,8,blue,'white',3)+circle(time(c.finish),Y(c.tp),7,green,'white',2.5)
      const badgeY=Math.min(B-25,Math.max(T+25,y+c.side*70))
      const badgeX=x+(c.id==='01'?98:0)
      f+=line(x,y+9*c.side,badgeX,badgeY,blue,2.7)+circle(badgeX,badgeY,21,blue,'white',3)
      f+=txt(badgeX,badgeY+7,c.id,20,'white',true,'middle')
    }
    s+='<g transform="translate(24 '+(129+index*604)+')">'+f+'</g></g>'
  }
  s+=txt(32,3153,'Local MT5 replay   /   Cropped to the screenshot price ranges. The full-size trade charts show each 1m signal.',20,muted)
  return s
}
function render(s,w,h,output,scale=1){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Math.round(w*scale)+'" height="'+Math.round(h*scale)+'" viewBox="0 0 '+w+' '+h+'">'+s+'</svg>'
  return sharp(Buffer.from(svg)).png().toFile(output)
}
async function main(){
  for(const a of cases) await render(full(a),1440,1070,a.id+'-'+a.direction.toLowerCase()+'.png',1.5)
  await render(overview(),1952,1948,'setups.png')
  await render(context(),1840,3170,'context.png')
}
main().catch(err=>{console.error(err);process.exitCode=1})

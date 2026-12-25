// Fixed bar spacing makes market closures visible as a date change, not a gap
// thousands of pixels wide. Price coordinates always use the actual tape.
const svg=$('chart'), pointer=$('cursor'), area=$('viewport');
const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
const visibleBars=()=> (frame===5?current.five:current.one).filter(b=>reveal||b[0]<current.anchor+300);
const nearest=(bars,t)=>Math.max(0,bars.findLastIndex(b=>b[0]<=t));
const fmtTime=t=>stamp(t).slice(5);
const colors={up:'#009989',down:'#ee5062',axis:'#536581',grid:'#e9eef6',zone:'#a021ae'};
const sessionColors={'Tokyo':'#8c54d0','London':'#3774d7','New York':'#c47422'};
function fitView(focus=''){
  const bars=visibleBars(),n=bars.length;
  const first=Math.min(edit.zone.source,$('alt').checked&&comparison()?comparison().source:Infinity,
    $('original').checked?current.zone.source:Infinity);
  const origin=nearest(bars,edit.zone.source),test=nearest(bars,current.anchor);
  const cap=Math.max(30,Math.round((area.clientWidth-80)/12));
  let size=Math.min(n,Math.max(Math.min(cap,90),n-nearest(bars,first)+9));
  if(frame===1)size=Math.min(n,reveal?Math.max(55,cap):n);
  if(focus)size=Math.min(n,clamp(Math.floor(cap*.64),24,60));
  const idx=focus==='source'?origin:test;
  const end=focus?clamp(idx+Math.floor(size*.6),size,n):n;
  view={size,end,scale:1,shift:0};hover=null;paint();
}
function zoom(factor,at=0.85){
  const n=visibleBars().length;
  const size=clamp(Math.round(view.size*factor),Math.min(12,n),n);
  view.end=clamp(view.end+Math.round((size-view.size)*(1-at)),size,n);
  view.size=size;hover=null;paint();
}
function priceScale(factor){
  view.scale=clamp(factor,.25,12);hover=null;paint();
}
function inspectZone(){
  if(!allowed(current,edit))return;
  const z=edit.zone;
  frame=5;fitView('source');
  const {span}=geometry;
  const candle=current.five.find(o=>o[0]===z.source);
  const region=Math.max(z.high-z.low,candle[2]-candle[3],.1);
  view.scale=clamp(span/(region*5),1,10);
  const {floor,ceil}=getGeometry();
  view.shift=(z.high+z.low-floor-ceil)/2;
  paint();
}
function getGeometry(){
  const bars=visibleBars(),{size,end,scale,shift}=view;
  const w=area.clientWidth,h=area.clientHeight,r=w-71,b=h-32,top=w<540?58:43;
  const pad=clamp(r*.07,14,68),dx=(r-pad-6)/size,start=end-size;
  const x=i=>6+(i-start+.5)*dx;
  const index=x=>clamp(start+Math.floor((x-6)/dx),0,bars.length-1);
  const byTime=t=>t<bars[0][0]?-20:t>=bars.at(-1)[0]+frame*60?r+10:x(nearest(bars,t));
  const part=bars.slice(start,end);
  let lo=Math.min(...part.map(a=>a[3])),hi=Math.max(...part.map(a=>a[2]));
  const z=edit.zone;
  if(byTime(z.source)<r&&view.scale===1&&!shift&&allowed(current,edit)){
    lo=Math.min(lo,z.low);hi=Math.max(hi,z.high);
  }
  const span=Math.max(.5,hi-lo)*1.14/scale;
  let mid=(lo+hi)/2;
  // Keep the marked zone in sight when enlarging candles near a price extreme.
  if(scale>1&&allowed(current,edit)&&byTime(z.source)<r){
    const center=(z.high+z.low)/2;
    const margin=Math.max(0,.41*span-(z.high-z.low)/2);
    mid=clamp(mid,center-margin,center+margin);
  }
  mid+=shift;
  const floor=mid-span/2,ceil=mid+span/2,py=(b-top)/span;
  const y=p=>b-(p-floor)*py,price=y=>floor+(b-y)/py;
  return {w,h,r,b,top,dx,start,end,x,index,byTime,part,bars,floor,ceil,span,py,y,price};
}
function rect(x,y,w,h,color,attrs=''){
  return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+color+'" '+attrs+'/>';
}
function line(x,y,a,b,color,attrs=''){
  return '<line x1="'+x+'" y1="'+y+'" x2="'+a+'" y2="'+b+'" stroke="'+color+'" '+attrs+'/>';
}
function caption(x,y,s,c=colors.axis,anchor='middle',size=12,attrs=''){
  return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+c+'" '+attrs+'>'+s+'</text>';
}
function tag(x,y,s,color,bg,width,attrs=''){
  return '<g '+attrs+'>'+rect(x,y-10,width,20,bg,'rx="3"')+caption(x+width/2,y+4,s,color,'middle',12,'font-weight="550"')+'</g>';
}
function stepFor(value){
  const unit=10**Math.floor(Math.log10(value));
  return [1,2,2.5,5,10].find(x=>x*unit>=value)*unit;
}
function drawGrid(g){
  const {r,b,py,y,price,x,dx,start,end,bars}=g;
  let a='',axis='';
  const step=stepFor(39/py);
  for(let p=Math.ceil(price(b)/step)*step;p<price(5);p+=step){
    const level=Math.round(y(p))+.5;
    a+=line(0,level,r,level,colors.grid);
    axis+=caption(r+9,level+4,money(p),colors.axis,'start');
  }
  const minutes=[1,2,5,10,15,30,60,90,120,180,240,360,720,1440].find(n=>n/frame*dx>=72)||1440;
  let last=-60;
  for(let i=start;i<end;i++){
    const t=bars[i][0],day=i>0&&stamp(t).slice(0,10)!==stamp(bars[i-1][0]).slice(0,10);
    const xx=Math.round(x(i))+.5;
    if(!day&&((t+19800)/60)%minutes!==0||xx-last<53||xx<20||Math.abs(xx-g.byTime(current.anchor))<64)continue;
    const value=day?pretty(t).split(' ').slice(0,2).join(' '):hm(t);
    a+=line(xx,0,xx,b,day?'#cbd6e9':colors.grid);
    axis+=caption(xx,b+20,value,colors.axis,'middle',12,day?'font-weight="600"':'');last=xx;
  }
  return [a,axis];
}
function sessionsLayer(g){
  const {bars,start,end,x,dx,y,r,b}=g;
  if(!$('sessions').checked)return '';
  let s='';
  for(const range of current.ranges){
    const name=range.name,c=sessionColors[name];
    const begin=bars.findIndex(a=>a[0]>=range.start),stop=bars.findLastIndex(a=>a[0]<range.end);
    if(begin<0||stop<start||begin>=end||begin>stop)continue;
    const part=bars.slice(begin,Math.min(stop+1,end));
    const y1=y(Math.max(...part.map(a=>a[2]))),y2=y(Math.min(...part.map(a=>a[3])));
    const x1=x(begin)-dx/2,x2=stop===bars.length-1&&bars[stop][0]+frame*60<range.end?r+3:x(stop)+dx/2;
    s+=rect(x1,y1,x2-x1,y2-y1,c,'fill-opacity=".045" stroke="'+c+'" stroke-opacity=".48" stroke-width=".9"');
    const left=Math.max(6,x1+4),width=12+name.length*6;
    if(x2-left>width&&left+width<r&&y1>24&&y1<b){
      s+=rect(left,y1-20,width,17,c,'fill-opacity=".12" rx="3"')+caption(left+width/2,y1-8,name,c,'middle',11,'font-weight="550"');
    }
  }
  return s;
}
function candles(g){
  let out='<g shape-rendering="crispEdges">';
  const wide=Math.max(1,Math.floor(g.dx*(+$('weight').value)/100));
  for(let i=g.start;i<g.end;i++){
    const [,o,h,l,c]=g.bars[i],color=c>=o?colors.up:colors.down;
    const x=Math.floor(g.x(i))+.5,top=g.y(Math.max(o,c)),height=Math.max(1.5,Math.abs(o-c)*g.py);
    out+=line(x,g.y(h),x,g.y(l),color,'stroke-width="'+(g.dx>21?1.65:1)+'"');
    out+=rect(Math.round(x-wide/2),Math.round(top),wide,Math.round(height),color);
  }
  return out+'</g>';
}
function drawZone(g,z,col,active){
  if(!(z?.high>z?.low))return '';
  const left=g.byTime(z.source)-g.dx/2,top=g.y(z.high),bottom=g.y(z.low),r=g.r;
  if(left>=r||top>=g.b||bottom<0)return '';
  const h=bottom-top,w=r-left;
  if(!active)return rect(left,top,w,h,'none','stroke="'+col+'" stroke-width="2" stroke-dasharray="6 4" pointer-events="none"');
  let a=rect(left,top,w,h,col,'fill-opacity=".22" stroke="'+col+'" stroke-width="1.7" data-act="move"');
  if(frame===5&&left>=0){
    a+=rect(left-5,(top+bottom)/2-5,10,10,'white','rx="1.5" stroke="'+col+'" stroke-width="2" data-act="source"');
  }
  const reach=clamp(w*.35,11,30);
  for(const [k,y] of [['high',top],['low',bottom]]){
    const cx=r-(k==='high'?reach:Math.min(2*reach,w*.82));
    const hit=clamp(h*.25,1,6);
    a+=rect(Math.max(0,left+7),y-hit,Math.max(0,r-Math.max(0,left+7)),hit*2,'transparent','data-act="'+k+'"');
    a+='<circle cx="'+cx+'" cy="'+y+'" r="5.1" fill="white" stroke="'+col+'" stroke-width="2" data-act="'+k+'"/>';
    a+=rect(cx-9,y-8,18,16,'transparent','data-act="'+k+'"');
  }
  return a;
}
function priceTags(g,z){
  if(!(z.high>z.low)||g.byTime(z.source)>=g.r)return '';
  const top=g.y(z.high),bottom=g.y(z.low),m=(top+bottom)/2;
  let s='';
  for(const [k,y,yy] of [['high',top,Math.min(m-11,top)],['low',bottom,Math.max(m+11,bottom)]]){
    if(y<0||y>g.b)continue;
    const display=clamp(yy,12,g.b-11);
    s+=line(g.r,y,g.r+6,display,colors.zone,'stroke-width="1.5"');
    s+=tag(g.r+5,display,money(z[k]),'white',colors.zone,64,'data-act="'+k+'"');
  }
  return s;
}
function paint(){
  if(!current||area.clientWidth<180||area.clientHeight<150)return;
  const g=geometry=drag&&drag.editing?drag.g:getGeometry();
  const {w,h,r,b}=g;
  for(const el of [svg,pointer])el.setAttribute('viewBox','0 0 '+w+' '+h);
  const [grid,axes]=drawGrid(g),z=edit.zone;
  const testX=g.byTime(current.anchor);
  const testVisible=testX>=0&&testX<r;
  const testLabel='Test · '+hm(current.anchor);
  let layer='<defs><clipPath id="panel"><rect width="'+r+'" height="'+b+'"/></clipPath></defs><g clip-path="url(#panel)">';
  layer+=grid+sessionsLayer(g);
  if(testVisible)layer+=line(testX,0,testX,b,'#4e668c','stroke-dasharray="3 5" stroke-opacity=".62"');
  layer+=candles(g);
  layer+=drawZone(g,z,colors.zone,true);
  if($('original').checked)layer+=drawZone(g,current.zone,'#245fcf',false);
  if($('alt').checked)layer+=drawZone(g,comparison(),'#c1670f',false);
  layer+='</g>'+line(0,b,r,b,'#d7dfed')+line(r,0,r,b,'#d7dfed')+axes;
  if(testVisible)layer+=tag(clamp(testX-42,1,r-85),b+15,testLabel,'#2b4367','#e6edf8',84);
  layer+=rect(r,0,w-r,b,'transparent','data-act="scale" style="cursor:ns-resize"')+priceTags(g,z);
  svg.innerHTML=layer;
  pressed($('m5'),frame===5);pressed($('m1'),frame===1);pressed($('future'),reveal);
  $('future').querySelector('span').textContent=reveal?'Hide next bars':'Reveal next bars';
  text('frame',frame+'m');
  $('out').disabled=view.size>=g.bars.length;$('in').disabled=view.size<=12;
  $('height').value=view.scale;
  drawHover();
}
function drawHover(){
  const g=geometry;
  if(!g)return;
  let overlay='',index=g.end-1;
  if(hover&&hover.x>=0&&hover.x<g.r&&hover.y>=0&&hover.y<g.b){
    const {x,y}=hover;
    index=clamp(g.index(x),g.start,g.end-1);
    const xx=g.x(index);
    overlay+=line(xx,0,xx,g.b,'#7f8da3','stroke-dasharray="3 3"');
    overlay+=line(0,y,g.r,y,'#7f8da3','stroke-dasharray="3 3"');
    overlay+=tag(clamp(xx-53,0,g.r-106),g.b+15,fmtTime(g.bars[index][0]),'#fff','#1e2c43',106);
    const closeToTag=[edit.zone.high,edit.zone.low].some(p=>Math.abs(g.y(p)-y)<29);
    if(!drag?.editing)overlay+=tag(closeToTag?g.r-82:g.r+3,clamp(y,12,g.b-10),money(g.price(y)),'#fff','#1e2c43',66);
  }
  pointer.innerHTML=overlay;
  const [,o,h,l,c]=g.bars[index];
  $('ohlc').style.color=c>=o?'#008676':'#d4374c';
  text('ohlc','O '+money(o)+'  H '+money(h)+'  L '+money(l)+'  C '+money(c));
}
function coords(e){
  const bounds=svg.getBoundingClientRect();
  return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};
}
function originAt(g,x){
  const end=g.bars.findLastIndex(a=>a[0]<current.anchor);
  return end<0?null:g.bars[Math.min(g.index(x),end)][0];
}
function startDrag(e){
  if(!ready||drag||e.button!==0||!geometry)return;
  const g=geometry,{x,y}=coords(e);
  if(y>=g.b)return;
  const kind=action||e.target.closest('[data-act]')?.dataset.act||'pan';
  if(action&&(x>=g.r||g.bars[g.index(x)][0]>=current.anchor)){
    text('hint','Pick a 5m candle before the test. Esc cancels.');return;
  }
  if(action==='source'){
    setZone({...edit.zone,source:originAt(g,x)});setAction('');return;
  }
  if(action==='tips'||action==='pair'){
    const second=g.bars[g.index(x)],first=current.five.find(b=>b[0]===edit.zone.source);
    const z=combineBars(edit.zone,first,second,action);
    if(!z){text('hint','Choose another candle with a distinct edge. Esc cancels.');return;}
    setZone(z,{mode:action,time:second[0]});setAction('');return;
  }
  const editing=!['scale','pan'].includes(kind);
  if(editing&&!allowed(current,edit)&&kind!=='draw'){reflect();return;}
  if(editing)clearTimeout(saveTimer);
  drag={id:e.pointerId,kind,g,x,y,editing,zone:clone(edit.zone),pair:edit.pair,view:{...view}};
  svg.setPointerCapture(e.pointerId);
  e.preventDefault();
}
function dragMove(e){
  const {x,y}=coords(e);
  hover={x,y};
  if(!drag){drawHover();return;}
  if(e.pointerId!==drag.id)return;
  const {kind,g,zone,view:before}=drag;
  const delta=-(y-drag.y)/g.py;
  if(kind==='scale'){priceScale(before.scale*Math.exp((drag.y-y)/150));return;}
  if(kind==='pan'){
    view.end=clamp(before.end-Math.round((x-drag.x)/g.dx),before.size,g.bars.length);
    view.shift=before.shift-delta;paint();return;
  }
  const z={...zone};
  if(kind==='source')z.source=originAt(g,x);
  if(kind==='draw'){
    const a=round(g.price(drag.y)),b=round(g.price(y));
    z.source=originAt(g,drag.x);z.high=Math.max(a,b);z.low=Math.min(a,b);
    if(z.high===z.low)z.high=round(z.low+.01);
  }
  if(kind==='high')z.high=round(Math.max(zone.low+.01,zone.high+delta));
  if(kind==='low')z.low=round(Math.min(zone.high-.01,zone.low+delta));
  if(kind==='move'){z.low=round(zone.low+delta);z.high=round(zone.high+delta);}
  if(!allowed(current,{...edit,pair:undefined,zone:z}))return;
  if(zoneEqual(z,zone))edit.pair=drag.pair;else delete edit.pair;
  edit.zone=z;synchronize();reflect();paint();
}
function endDrag(cancel){
  if(!drag)return;
  const d=drag;drag=null;
  if(svg.hasPointerCapture(d.id))svg.releasePointerCapture(d.id);
  if(cancel){edit.zone=d.zone;edit.pair=d.pair;view=d.view;synchronize();reflect();}
  else if(d.editing&&!zoneEqual(d.zone,edit.zone))changed(true);
  if(d.editing&&dirty&&allowed(current,edit)){
    clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(false),850);
  }
  setAction('');hover=null;paint();
}
svg.addEventListener('pointerdown',startDrag);
svg.addEventListener('pointermove',dragMove);
svg.addEventListener('pointerup',e=>{if(drag?.id===e.pointerId)endDrag(false);});
svg.addEventListener('pointercancel',()=>endDrag(true));
svg.addEventListener('lostpointercapture',()=>endDrag(true));
svg.addEventListener('pointerleave',()=>{hover=null;drawHover();});
svg.addEventListener('wheel',e=>{
  if(!geometry||e.ctrlKey||drag||!e.deltaY)return;
  e.preventDefault();
  const {x}=coords(e);
  if(x>=geometry.r||e.shiftKey)priceScale(view.scale*(e.deltaY>0?.87:1.15));
  else zoom(e.deltaY>0?1.16:.86,clamp((x-6)/(geometry.dx*view.size),0,1));
},{passive:false});
$('in').onclick=()=>zoom(.75);
$('out').onclick=()=>zoom(1.33);
$('fit').onclick=()=>fitView();
$('zoneFocus').onclick=inspectZone;
$('testFocus').onclick=()=>fitView('test');
$('sourceFocus').onclick=()=>{frame=5;fitView('source');};
$('sessions').onchange=paint;
$('weight').oninput=()=>{
  try{localStorage.setItem('tickspire.bodyWidth',$('weight').value);}catch{}
  paint();
};
try{$('weight').value=localStorage.getItem('tickspire.bodyWidth')||72;}catch{}
$('height').oninput=()=>priceScale(+$('height').value);
function toggleFocus(){pressed($('full'),document.body.classList.toggle('focus'));}
$('full').onclick=toggleFocus;
$('m1').onclick=()=>{setAction('');frame=1;fitView();};
$('m5').onclick=()=>{setAction('');frame=5;fitView();};
$('future').onclick=()=>{setAction('');reveal=!reveal;explain();fitView();};
document.addEventListener('keydown',e=>{
  if(!ready||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'){
    if(drag)endDrag(true);
    else if(action)setAction('');
    else if(document.body.classList.contains('focus'))toggleFocus();
    return;
  }
  if(drag)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();persist();return;}
  if(e.ctrlKey||e.metaKey||e.altKey||e.target.matches('input, select, textarea'))return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go(e.key==='ArrowLeft'?-1:1);}
});
new ResizeObserver(()=>{if(current)paint();}).observe(area);
boot();

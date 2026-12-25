import {get,file} from './io.mjs';
import {writeFileSync} from 'node:fs';
import {kept} from '../ranking/io.mjs';
const labels=kept();
const {byMonth,stats}=get('review.json');
const {rows}=get('sets.json');
const plot=byMonth.map((r,i)=>{
  const h=rows[i].h,start=Math.min(r.target.source,r.r4.draw?.source??Infinity,r.r6.draw?.source??Infinity);
  return {...r,notes:labels[i].v.notes||'',bars:h.filter(b=>b.time>=start-12*300).map(b=>[b.time,b.open,b.high,b.low,b.close])};
});
const bundle=JSON.stringify(plot).replaceAll('<','\\u003c');
const s=stats.all;
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tickspire · R6 zone review</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#162a3f;background:#f2f5f9;font:15px/1.5 "Segoe UI",Arial,sans-serif}
main{margin:auto;max-width:1650px;padding:20px 3%}h1{font-size:clamp(24px,3vw,36px);margin:6px 0 2px;letter-spacing:-.03em}small{font-size:12px;letter-spacing:.11em;font-weight:700;color:#4d6274}
section{background:white;border:1px solid #d6dfea;border-radius:14px;margin:16px 0;padding:16px 20px}
nav,.compare{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
nav{margin-top:16px}select,button{max-width:100%;border:1px solid #becbd7;padding:10px;border-radius:8px;background:white;color:inherit;font:inherit}
button{cursor:pointer;background:#133351;color:white}button:disabled{opacity:.55}#case{min-width:225px;max-width:100%}
#notice{color:#315571;background:#edf5fd;border-radius:6px;padding:8px 12px}
.compare>div{padding:4px 12px;border-left:4px solid;flex:1;min-width:215px}
strong{font-size:18px}#chart{min-height:300px;overflow-x:auto}svg{display:block;width:100%;min-width:820px}
svg text{font:15px "Segoe UI",Arial,sans-serif;fill:#334861}p{margin:.6em 0}a{color:#215b85}label{cursor:pointer}
#notes{white-space:pre-line;color:#4c4461}#navpos{margin-left:auto}small a{letter-spacing:0}
</style><main><small>TICKSPIRE &nbsp;/&nbsp; XAUUSD &nbsp;/&nbsp; M5 &nbsp; · &nbsp; <a href="results.md">R6 results</a></small>
<h1>Which zone won at the return?</h1>
<p>R5c matched <b>${s.r4.match}/123</b>. R6 matched <b>${s.r6.match}/123</b>. A match needs the same side, the same source candle and at least 90% price overlap by intersection over union. All candles end at the reviewed return. These are drawing tests.</p>
<nav><select id="filter" aria-label="Review group"></select><button id="prev" aria-label="Previous case">←</button><select id="case" aria-label="Review"></select><button id="next" aria-label="Next case">→</button><span id="navpos"></span></nav>
<section><div id="notice"></div><p id="caseinfo"></p><div class="compare" id="compare"></div><div id="chart"></div>
<p id="notes"></p></section>
<p>Toggle a band to see overlapping marks. The dot marks its source at the far edge. The vertical line marks the return. Times are IST. Each review uses models that excluded its review month. The reviews helped shape the model design.</p>
</main><script>
const data=${bundle},el=id=>document.getElementById(id),opt=(n,v)=>new Option(n,v);
const fmt=t=>new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const sets=[['Old misses with correct choice available',t=>t.available&&!t.r4.match],['Recovered',t=>!t.r4.match&&t.r6.match],['Regressed',t=>t.r4.match&&!t.r6.match],['Unresolved competition',t=>t.available&&!t.r6.match],['Unavailable zone',t=>!t.available],['Custom',t=>t.custom],['Source edited',t=>t.moved],['All reviews',t=>true]];
let active=[],idx=0;
const palette=['#9127b9','#ce650f','#0069bb'],titles=['Your zone','R5c choice','R6 choice'];
function build(){
 active=data.filter(sets[+el('filter').value][1]);
 const c=el('case');c.replaceChildren(...active.map((r,i)=>opt(r.id+'  ·  '+fmt(r.a),i)));go(0);
}
function go(i){
 if(i<0||i>=active.length)return;
 idx=i;const r=active[i],p=r.r6;
 el('case').value=String(i);el('prev').disabled=i===0;el('next').disabled=i===active.length-1;
 el('navpos').textContent=(i+1)+' / '+active.length;
 const issue=r.reason==='Boundary'?'The right source existed, but the edges missed 90% overlap.':r.reason==='Contact'?'The band existed, but it did not qualify for this return.':'The reviewed source was absent from the active book.';
 const outcome=p.match?(r.r4.match?'Kept the correct zone.':'Recovered your zone.'):(r.r4.match?'Lost a previous match.':r.available?'A competing candle won.':issue);
 el('notice').textContent=outcome+'  '+(p.rank?'Your zone ranked '+p.rank+' of '+r.total+'.':'No exact match in the '+r.total+' candidates.')+(r.dual?' You accepted two possible sources here. The main score uses your final edit.':'');
 el('caseinfo').textContent=r.id+'  ·  '+(r.target.side==='long'?'Demand / long':'Supply / short')+'  ·  '+fmt(r.a)+' IST'+(r.custom?'  ·  Custom':'')+(r.moved?'  ·  Source moved':'');
 const boxes=[r.target,r.r4.draw,p.draw],c=el('compare');c.replaceChildren();
 boxes.forEach((b,k)=>{
  const d=document.createElement('div');d.style.borderColor=palette[k];const input=document.createElement('input');input.type='checkbox';input.checked=!!b;input.disabled=!b;input.id='toggle'+k;input.onchange=paint;
  const lab=document.createElement('label');lab.append(input,titles[k]);d.append(lab,document.createElement('br'));
  const strong=document.createElement('strong');strong.textContent=b?b.low.toFixed(2)+' – '+b.high.toFixed(2):'No contact';d.append(strong);
  if(b)d.append(document.createElement('br'),fmt(b.source).slice(5)+' · '+(b.variant||'Reviewed')+' · '+b.side);
  c.append(d);
 });
 el('notes').textContent=r.notes?'Your note   “'+r.notes+'”':'';
 function paint(){
  const h=r.bars,W=Math.max(1320,h.length*8+120),H=555,right=W-96,lo=Math.min(...h.map(b=>b[3]),...boxes.filter(Boolean).map(b=>b.low)),hi=Math.max(...h.map(b=>b[2]),...boxes.filter(Boolean).map(b=>b.high)),pad=Math.max((hi-lo)*.06,.1);
  const step=(right-14)/h.length,x=i=>14+(i+.5)*step,y=v=>12+(hi+pad-v)/(hi-lo+2*pad)*(H-56);
  let v='<svg viewBox="0 0 '+W+' '+H+'" style="min-width:'+Math.floor(W*.79)+'px" role="img" aria-label="5 minute candles and zone comparison">';
  function line(a,b,c,d,color,w,dash=''){return '<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+color+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>'}
  for(let n=0;n<=8;n++){const q=hi-(hi-lo)*n/8;v+=line(10,y(q),right,y(q),'#e1e9ee',1)+'<text x="'+(right+9)+'" y="'+(y(q)+5)+'">'+q.toFixed(2)+'</text>'}
  h.forEach(([t,o,u,l,c],j)=>{
   const col=c>=o?'#008f7a':'#dd4456',w=Math.min(14,.76*step);
   if(j%Math.ceil(h.length/10)===0)v+=line(x(j),10,x(j),H-39,'#e9eef3',1)+'<text text-anchor="middle" x="'+Math.max(24,x(j))+'" y="'+(H-11)+'">'+fmt(t).slice(11)+'</text>';
   v+='<g><title>'+fmt(t)+' O '+o+' H '+u+' L '+l+' C '+c+'</title>'+line(x(j),y(u),x(j),y(l),col,1.4)+'<rect x="'+(x(j)-w/2)+'" y="'+y(Math.max(o,c))+'" width="'+w+'" height="'+Math.max(1.7,Math.abs(y(c)-y(o)))+'" fill="'+col+'"/></g>';
  });
  boxes.forEach((box,k)=>{
   if(!box||!el('toggle'+k).checked)return;
   const i=h.findIndex(b=>b[0]===box.source);if(i<0)return;
   const left=x(i),t=y(box.high),b=y(box.low),col=palette[k],dash=['','9 6','3 4'][k];
   v+='<rect x="'+left+'" y="'+t+'" width="'+(right-left)+'" height="'+(b-t)+'" fill="'+col+'" fill-opacity=".085" stroke="'+col+'" stroke-width="'+(3-k*.45)+'" stroke-dasharray="'+dash+'"/>';
   v+='<circle cx="'+left+'" cy="'+(box.side==='long'?b:t)+'" r="'+(8-2*k)+'" fill="white" stroke-width="2.6" stroke="'+col+'"/>';
  });
  v+=line(x(h.length-1),10,x(h.length-1),H-39,'#213448',1,'5 4');
  el('chart').innerHTML=v+'</svg>';el('chart').scrollLeft=el('chart').scrollWidth;
 }
 paint();
}
sets.forEach(([name,ok],i)=>{const n=data.filter(ok).length,o=opt(name+' ('+n+')',i);o.disabled=!n;el('filter').add(o)});
el('filter').onchange=build;el('case').onchange=e=>go(+e.target.value);
el('next').onclick=()=>go(idx+1);el('prev').onclick=()=>go(idx-1);build();
</script></html>`;
writeFileSync(file('zones.html'),html);

// Loaded after the common drawing and table helpers in cases.mjs.
let rows=[],i=0,view='setup';
const score=v=>(100*v.score).toFixed(1);
const band=z=>z?z.side.toUpperCase()+' '+f(z.low)+' – '+f(z.high)+' · '+time(z.time??z.source):'None';
$('journal').innerHTML=table(['Case','Reference zone · IST','Selected zone · IST','Journal / old / latest TP','Latest decision','Journal lesson'],
  [...journal].sort((a,b)=>Number(b.eligible)-Number(a.eligible)).map(({id,eligible,expected,both,latest:b,ref})=>[
    id+(eligible?'':' · Skip'),band(ref),band(b.selected),[expected,both.goal?.price,b.goal].map(f).join(' / '),
    (b.matchedEntry?'Matched entry':b.opened?'Different entry':'No fill')+' · '+b.why,ref.lesson]));

function select(current){
  const masked=$('mask').checked;
  $('group').disabled=$('verdict').disabled=masked;
  if(masked){$('group').value='mixed';$('verdict').value='';}
  const group=$('group').value,filter=$('verdict').value;
  rows=list.filter(r=>group==='mixed'||r.group===group)
    .filter(t=>!filter||t.decision.current.exact===(filter==='same')).sort((a,b)=>a.entryTime-b.entryTime);
  if(!rows.length){$('verdict').value='';return select(current);}
  i=Math.max(0,rows.indexOf(current));
  $('pick').innerHTML=rows.map((r,j)=>'<option value="'+j+'">'+(masked?'':r.decision.id+' · ')+time(r.entryTime)+' · '+r.side.toUpperCase()+
    (masked?'':' · '+signed(r.r))+'</option>').join('');
  $('note').textContent=masked?'All 52 original fills in time order. The price path ends before the fill.':
    'The chart shows the original fill. Compare the earlier revision and the latest setup-specific check below. '+
    rows.filter(r=>r.decision.current.exact).length+' of '+rows.length+' kept the same minute and direction.';
  show();
}
function show(){
  const t=rows[i],d=t.decision,long=t.side==='long',masked=$('mask').checked;
  if(masked&&view==='exitBars')view='trigger';
  $('pick').value=String(i);
  $('count').textContent=(i+1)+' / '+rows.length;
  $('prev').disabled=i===0;$('next').disabled=i===rows.length-1;
  $('exitBars').disabled=masked;
  for(const v of ['origin','setup','trigger','exitBars'])$(v).setAttribute('aria-pressed',String(view===v));
  $('title').textContent=(masked?'':d.id+' · ')+t.side.toUpperCase()+'  ·  '+time(t.entryTime)+' IST';
  $('outcome').className=masked?'':t.result;
  $('outcome').textContent=masked?'Outcome hidden':(t.r>0?'Target reached':'Stop reached')+' · '+signed(t.r)+'  ·  '+time(t.exitTime);
  const stats=[[(long?'Demand':'Supply')+' zone',f(t.low)+' – '+f(t.high),'zone'],['Entry',f(t.entry),''],['Stop',f(t.sl),'stp'],
    ['Target',f(t.tp),'tgt'],['Planned',t.rr.toFixed(2)+'R',''],['Spread',f(t.spread),''],
    ['M5 response',score(d.read),''],['M1 break',score(d.breakout),''],['TP score',score(d.target),'']];
  $('numbers').innerHTML=stats.map(([label,val,c])=>'<div class="stat '+c+'"><small>'+label+'</small>'+val+'</div>').join('');
  const source=(t.variant||'Band')+' from '+time(t.source)+'. ';
  const evidence=d.breakout.reclaim?'The quote and close passed all four reclaim checks.':
    d.read.pass&&d.breakout.modelPass?'Both model scores cleared their thresholds.':'At this quote at least one score was weak and the reclaim was incomplete.';
  const cards=[['01 · M5 rejection',source+d.five],['02 · M1 break',d.minute],
    ['03 · Replay decision',masked?'Check the M1 close against '+f(t.prior)+'. '+evidence:'Latest · '+d.current.disposition+' Earlier · '+d.disposition],
    ['04 · Original outcome',masked?'Reveal the outcome to check the price path after entry.':d.result]];
  $('steps').innerHTML=cards.map(([h,p])=>'<section><h3>'+h+'</h3><p>'+safe(p)+'</p></section>').join('');
  const o=t.objective,obs=[...(o?.closerMajor||[]),...(o?.minor||[])].sort((a,b)=>Math.abs(t.entry-a.price)-Math.abs(t.entry-b.price));
  $('obstacles').innerHTML='<p>'+safe(evidence)+' The structural target had to offer at least 2R at the quote.</p>'+
    table(['Role','Pivot time · IST','Price','Selection evidence'],[...obs.map(b=>[b.major?'Closer major':'Lesser / broken',time(b.time),f(b.price),b.why]),
    ['Selected',time(t.targetTime),f(t.tp),o?.why??'Structural objective']]);
  draw(t,masked);
}
$('group').onchange=()=>select();
$('verdict').onchange=()=>select();
$('mask').onchange=()=>select(rows[i]);
$('pick').onchange=()=>{i=Number($('pick').value);show();};
$('prev').onclick=()=>{if(i>0){i--;show();}};
$('next').onclick=()=>{if(i<rows.length-1){i++;show();}};
for(const v of ['origin','setup','trigger','exitBars'])$(v).onclick=()=>{view=v;show();};
select();


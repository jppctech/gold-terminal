'use strict';
const $=id=>document.getElementById(id);
const data=JSON.parse($('dataset').textContent);
const suggestions=JSON.parse($('suggestions').textContent);
const customModel=JSON.parse($('customModel').textContent);
const rankingModel=JSON.parse($('rankingModel').textContent);
if(rankingModel.batch!==data.digest||rankingModel.base!==customModel.model)throw Error('Wrong ranking layer.');
const rankFor=r=>rankingModel.rows[r.key];
const selectionModel=JSON.parse($('selectionModel').textContent);
if(selectionModel.batch!==data.digest)throw Error('Wrong independent selection layer.');
const selectionFor=r=>selectionModel.rows[r.key];
const rankModes=['misses','custom','scanner','selection','unmatched','reviewed'];
const newModes=['selection','unmatched','reviewed'];
const rankQueue=(r,mode)=>mode==='selection'?selectionFor(r)?.custom:mode==='unmatched'?
  selectionFor(r)?.custom&&!selectionFor(r).matched:mode==='reviewed'?!!selectionFor(r):
  mode==='misses'?rankFor(r)?.miss:mode==='scanner'?
  rankFor(r)?.custom&&!rankFor(r).scan.matched:mode==='custom'&&rankFor(r)?.custom;
if(customModel.batch!==data.digest)throw Error('Wrong comparison layer.');
if(suggestions.batch!==data.digest)throw Error('Wrong model batch.');
const modelFor=r=>suggestions.rows[r.key];
const startingZone=r=>modelFor(r).phase==='held'?r.zone:modelFor(r).zone;
const rows=data.rows, mapping=new Map(rows.map(r=>[r.key,r]));
const online=location.protocol==='http:'||location.protocol==='https:';
const storageKey='tickspire.zones.'+data.digest;
const money=x=>Number.isFinite(x)?x.toFixed(2):'—';
const round=x=>Math.round(x*100)/100;
const stamp=time=>new Date((time+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const hm=time=>stamp(time).slice(11);
const pretty=t=>new Date((t+19800)*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})+'   '+hm(t);
const label=side=>side==='long'?'Demand':'Supply';
const zoneEqual=(a,b)=>['side','source','high','low'].every(k=>a[k]===b[k]);
const clone=structuredClone;
const text=(id,v)=>$(id).textContent=v;
const pressed=(el,value)=>el.setAttribute('aria-pressed',String(!!value));
const statusLabel={pending:'Pending',accept:'Kept',reject:'Rejected',unsure:'Unsure'};
function combineBars(z,first,second,mode){
  if(!first||!second||first[0]===second[0]||!['tips','pair'].includes(mode))return null;
  const k=z.side==='long'?3:2;
  const low=mode==='pair'?Math.min(first[3],second[3]):Math.min(first[k],second[k]);
  const high=mode==='pair'?Math.max(first[2],second[2]):Math.max(first[k],second[k]);
  return high>low?{...z,low,high}:null;
}
function validPair(r,v){
  if(!v.pair)return true;
  const bar=t=>r.five.find(b=>b[0]===t&&t<r.anchor);
  const band=combineBars(v.zone,bar(v.zone.source),bar(v.pair.time),v.pair.mode);
  return band&&zoneEqual(band,v.zone);
}
const allowed=(r,v)=>r&&v?.key===r.key&&v.zone&&['long','short'].includes(v.zone.side)&&
  r.five.some(b=>b[0]===v.zone.source&&b[0]<r.anchor)&&
  [v.zone.low,v.zone.high].every(x=>Number.isFinite(x)&&x>0&&x<1e6&&round(x)===x)&&v.zone.low<v.zone.high&&
  typeof v.notes==='string'&&v.notes.length<=4000&&Object.hasOwn(statusLabel,v.verdict)&&['undecided','take','skip'].includes(v.trade)&&validPair(r,v);
const initial=r=>({key:r.key,zone:clone(startingZone(r)),notes:'',trade:'undecided',verdict:'pending',revision:0,
  ...(modelFor(r).phase!=='held'?{reviewModel:suggestions.modelId}:{})});
const saved=new Map();
let current,edit,dirty=false,ready=false,saving=null,saveTimer,revisionTag=0;
let frame=5,reveal=false,action='',hover=null,drag=null,geometry=null,view={};
let queue=rows.slice();
let options=[];
const comparison=()=>options[Number($('compare').value)]?.zone;
const pending=r=>!saved.has(r.key)||saved.get(r.key).verdict==='pending';
function choices(r){
  const m=modelFor(r);
  options=[];
  const picker=$('compare');picker.replaceChildren();
  function add(name,z,round=0,formed=null){
    if(!z||options.some(o=>o.round===round&&zoneEqual(o.zone,z)))return;
    picker.add(new Option(name+' · '+hm(z.source),String(options.length)));
    options.push({zone:z,round,formed});
  }
  const custom=customModel.rows[r.key];
  rankFor(r)?.choices.forEach(({zone,method,formed},i)=>add('Round 3 · '+(i+1)+' · '+method,zone,3,formed));
  const scan=rankFor(r)?.scan;
  if(scan?.zone)add('Round 3 · Scanner',scan.zone,4,scan.formed);
  const next=selectionFor(r);
  if(next?.zone)add('Round 4 · '+next.method,next.zone,5,next.formed);
  custom?.choices.forEach(({zone,method,formed},i)=>add('Round 2 · '+(i+1)+' · '+method,zone,2,formed));
  if(m.phase==='held')add('Held-out model',m.zone);
  add(m.custom.method,m.custom.zone);
  add('Other source',m.other);
  if(m.phase==='journal')add('Paper replay',m.scanner);
  add('Original',r.zone);add('Revised model',m.zone);
  add(r.kind==='proposal'?'Earlier alternative':'Earlier scanner',r.alternative);
  picker.selectedIndex=custom?0:Math.max(0,options.findIndex(o=>!zoneEqual(edit.zone,o.zone)));
  if($('batch').value==='scanner'&&scan?.zone)picker.selectedIndex=options.findIndex(o=>o.round===4);
  if(newModes.includes($('batch').value)&&next?.zone)picker.selectedIndex=options.findIndex(o=>o.round===5);
}
const status=(word,cls='')=>{text('saved',word);$('saved').className=cls;};
const receipt=()=>online?'Saved to project':'Saved in browser';
function updateProgress(){
  const n=Array.from(saved.values()).filter(x=>x.verdict!=='pending').length;
  text('progressText',n+' / '+rows.length+' reviewed');$('progress').value=n;
  text('count',rows.length);
  text('priorityCount',rows.filter(r=>modelFor(r).priority&&pending(r)).length);
}
function synchronize(){
  const v=edit.zone;
  $('high').value=money(v.high);$('low').value=money(v.low);$('source').value=v.source;
}
function reflect(){
  const z=edit.zone,side=z.side;
  const altered=!zoneEqual(current.zone,z);
  $('pairInfo').hidden=!edit.pair;
  if(edit.pair)text('pairInfo',(edit.pair.mode==='tips'?'Wick to wick':'Combined')+' · '+hm(z.source)+' and '+pretty(edit.pair.time)+' IST');
  const m=modelFor(current);
  text('modelHint',m.phase==='held'?'First review · Compare with the held-out model':
    (current.kind==='proposal'?'Original test · '+current.category:'Journal source · '+current.method)+
      (!altered?' · Same boundaries':$('original').checked?' · Original in blue':''));
  text('state',statusLabel[edit.verdict]+(!zoneEqual(startingZone(current),z)?' · Edited':''));
  pressed($('long'),side==='long');pressed($('short'),side==='short');
  for(const b of document.querySelectorAll('[data-v]'))pressed(b,b.dataset.v===edit.verdict);
  for(const b of document.querySelectorAll('[data-t]'))pressed(b,b.dataset.t===edit.trade);
  const b=current.five.find(o=>o[0]===current.anchor);
  const through=side==='long'?b[4]<z.low:b[4]>z.high;
  const miss=b[3]>z.high||b[2]<z.low;
  const sweep=side==='long'?b[3]<z.low:b[2]>z.high;
  const clear=side==='long'?b[4]>z.high:b[4]<z.low;
  text('facts','Width '+money(z.high-z.low)+'   ·   '+(miss?'No touch':(sweep?'Sweep':'Touch')+' · '+(through?'closed through':clear?'closed clear':'closed inside')));
  const original=current.zone;
  const percent=100*Math.max(0,Math.min(original.high,z.high)-Math.max(original.low,z.low))/
    (Math.max(original.high,z.high)-Math.min(original.low,z.low));
  $('difference').hidden=!altered||!allowed(current,edit);
  text('difference',percent.toFixed(1)+'% price overlap with original · '+(z.source===original.source?'Same source':'New source'));
  const candle=current.five.find(o=>o[0]===z.source);
  const [,o,h,l,c]=candle;
  const body=Math.abs(o-c),wick=z.side==='long'?Math.min(o,c)-l:h-Math.max(o,c);
  const form=z.low===l&&z.high===h?'Full candle':
    z.side==='long'&&z.low===l&&z.high===Math.min(o,c)||z.side==='short'&&z.low===Math.max(o,c)&&z.high===h?'Wick':'Custom band';
  text('sourceInfo',form+' · Selected 5m source at '+hm(z.source)+' IST · O '+money(o)+'  H '+money(h)+'  L '+money(l)+'  C '+money(c)+'.');
  text('wickInfo',(z.side==='long'?'Lower':'Upper')+' wick '+money(wick)+' · Body '+money(body)+
    (body?' · Wick is '+(100*wick/body).toFixed(1)+'% of the body.':' · Open equals close.'));
  $('warning').hidden=!!allowed(current,edit);
  text('warning','Upper price must exceed lower price. Use two decimals.');
  $('variants').hidden=!$('alt').checked;
  const alt=comparison();
  $('useAlt').hidden=!alt||!$('alt').checked;
  $('useAlt').disabled=!!alt&&zoneEqual(alt,z);
  if(alt){
    const choice=options[Number($('compare').value)];
    const layer=choice.round===5?selectionFor(current):choice.round>=3?rankFor(current):customModel.rows[current.key];
    const note=choice.round?(layer.fold==='all'?'123 drawings':'Review month excluded')+' · ':'';
    const timing=choice.formed?' · Confirmed by '+pretty(choice.formed)+' IST':'';
    const common=Math.max(0,Math.round(100*(Math.min(alt.high,z.high)-Math.max(alt.low,z.low))));
    const union=Math.max(1,Math.round(100*(Math.max(alt.high,z.high)-Math.min(alt.low,z.low))));
    const same=alt.source===z.source&&alt.side===z.side;
    text('compareDetails',note+pretty(alt.source)+' IST · '+money(alt.low)+'–'+money(alt.high)+
      ' · '+(100*common/union).toFixed(1)+'% overlap · '+(same?'Same source and side':'Different source or side')+timing);
  }
}
function changed(geometryChange=false){
  if(geometryChange)edit.verdict='pending';
  dirty=true;revisionTag++;status('Unsaved changes','dirty');
  reflect();clearTimeout(saveTimer);
  // Prices and notes are drafts until a decision is explicitly recorded.
  if(allowed(current,edit))saveTimer=setTimeout(()=>persist(false),850);
}
function setZone(zone,pair){
  if(!zone||zoneEqual(edit.zone,zone)&&edit.pair?.time===pair?.time&&edit.pair?.mode===pair?.mode)return;
  if(pair)edit.pair=pair;else delete edit.pair;
  edit.zone=clone(zone);synchronize();changed(true);paint();
}
function setAction(a){
  action=a;
  pressed($('draw'),a==='draw');pressed($('pick'),a==='source');
  pressed($('tips'),a==='tips');pressed($('pairBars'),a==='pair');
  $('hint').hidden=!a;
  const hint={draw:'Drag from the source candle across the zone height.',source:'Click the original 5m candle.',
    tips:'Click a second candle to connect the two '+(edit?.zone.side==='long'?'lows.':'highs.'),
    pair:'Click a second candle to include both full ranges.'};
  text('hint',a?hint[a]+' Esc cancels.':'');
}
function writeBrowser(record){
  const parsed=JSON.parse(localStorage.getItem(storageKey)||'{"records":[]}');
  const previous=parsed.records.find(x=>x.key===record.key);
  if((previous?.revision??0)!==record.revision)throw Error('Another tab changed this case. Export your draft or reload.');
  const entry={...record,batch:data.digest,revision:record.revision+1,savedAt:new Date().toISOString()};
  localStorage.setItem(storageKey,JSON.stringify({batch:data.digest,records:[...parsed.records.filter(x=>x.key!==record.key),entry]}));
  return entry;
}
async function writeRecord(input){
  const {key,zone,verdict,notes,trade,revision}=input;
  const row={key,zone:clone(zone),verdict,notes,trade,revision,reviewModel:input.reviewModel};
  if(input.pair)row.pair=clone(input.pair);
  if(!online)return writeBrowser(row);
  const res=await fetch('/reviews',{method:'POST',headers:{'Content-Type':'application/json','X-Zone-Batch':data.digest},
    body:JSON.stringify(row)});
  const output=await res.json();
  if(!res.ok)throw Error(output.error||'Could not save.');
  return output;
}
function errorMessage(message){
  status('Save failed','error');
  text('warning',message+' Your draft is still here. Export a backup.');$('warning').hidden=false;
}
async function persist(explicit=true){
  if(!ready)return false;
  clearTimeout(saveTimer);
  if(saving){const ok=await saving;if(!ok)return false;if(dirty)return persist(explicit);return true;}
  if(!dirty&&!explicit)return true;
  if(!allowed(current,edit)){reflect();$('warning').scrollIntoView({block:'nearest'});return false;}
  if(!dirty&&saved.has(current.key)){status(receipt(),'good');return true;}
  const marker=revisionTag;
  status('Saving…');
  const work=writeRecord(edit).then(entry=>{
    saved.set(entry.key,entry);edit.revision=entry.revision;updateProgress();
    if(marker===revisionTag){dirty=false;status(receipt(),'good');$('warning').hidden=true;}
    return true;
  }).catch(e=>{errorMessage(e.message);return false;}).finally(()=>{saving=null;});
  saving=work;
  const ok=await work;
  if(ok&&dirty&&!drag?.editing)return persist(true);
  return ok;
}
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});
function para(str){const p=document.createElement('p');p.textContent=str;$('reason').append(p);}
function explain(){
  const r=current,z=r.zone,m=modelFor(r);
  $('reason').replaceChildren();
  para((m.phase==='held'?'Model with this month held out':'Model from 100 reviews')+' · '+m.method+' · '+money(m.zone.low)+'–'+money(m.zone.high)+'. The source spans '+m.sizeRatio+'× the recent median range. Its rejection wick covers '+m.wickShare+'% of its range.');
  para('Compare shows a second boundary or a different source in orange. Use it copies that band for editing.');
  if(rankFor(r))para('Round 3 compares individual bands, including paired candles and defended wicks. Round 2 is still available. The orange comparison leaves your saved zone alone until you choose Use it.');
  const scan=rankFor(r)?.scan;
  const next=selectionFor(r);
  if(next)para('Round 4 · '+next.reason+'. '+(next.zone?
    'The scanner picked '+next.method+' at '+pretty(next.zone.source)+' IST. Compare with the saved review.':
    next.available?'The source is outside this chart.':'No qualifying contact. The comparison menu shows earlier choices.'));
  if(scan)para('Round 3 scanner at the return · '+scan.reason+'. '+(scan.zone?
    'Choose Round 3 · Scanner for the earlier choice.':scan.available?
    'The chosen source predates this chart.':'No active zone qualified.')+' A selection is separate from an entry.');
  para((r.kind==='proposal'?'Original ':'Journal ')+label(z.side).toLowerCase()+' from '+pretty(z.source)+' IST, '+money(z.low)+'–'+money(z.high)+'.');
  if(r.kind==='proposal'){
    const explanation={'Wick':'Outer wick to the nearest body edge.',
      'Body cluster':'The original wick and median body edge of a base with separate tails.',
      'Full candle':'The compact candle before the departure is shaded in full.'};
    para(explanation[r.method]+' '+r.session+' return. Price turned at '+money(r.peak)+' at '+hm(r.intervening)+'.');
    para('The original band had '+r.visits+' earlier contacts after departure. The test closed '+Math.round(r.recovery*100)+'% of its range away from the tested extreme.');
    if(r.category==='Near miss')para('This candle missed the original zone. The revised edge may change the result.');
    if(r.category==='Close through')para('The M5 close crossed the original far edge. Check the revised prices above.');
  }else{
    const v=r.held,base=r.levels;
    para('The new boundary uses the journal source. Independent search · '+m.scannerStatus+'.');
    if(reveal){
      para('New paper replay · '+m.decision);
      para('Journal target '+money(base.tp)+' · Stop '+money(base.sl)+' · Quote '+money(base.entry)+'.');
      para('Earlier scanner target '+money(v.target)+'. '+v.decision);
      para('Without the filter · '+r.unfiltered.decision);
      if(r.lesson)para(r.lesson);
      for(const a of v.attempts)para(a.clock+' · '+a.decision);
    }else para('Reveal next bars to see the execution notes.');
  }
  if(r.alternative)para((r.kind==='proposal'?'Competing origin':'Earlier scanner')+' at '+pretty(r.alternative.source)+', '+money(r.alternative.low)+'–'+money(r.alternative.high)+'.');
}
function loadCase(row){
  current=row;edit=clone(saved.get(row.key)??initial(row));dirty=false;
  frame=5;reveal=false;drag=null;hover=null;setAction('');
  const m=modelFor(row);
  const comparing=!!rankQueue(row,$('batch').value)&&(!newModes.includes($('batch').value)||!!selectionFor(row)?.zone);
  $('original').checked=!comparing&&m.phase!=='held'&&m.changed;$('alt').checked=comparing;
  choices(row);
  pressed($('priority'),queue.length>0&&queue.every(r=>modelFor(r).priority));
  $('info').open=false;
  text('caseBtn',row.kind==='journal'?'Journal '+row.name:row.name);
  $('caseBtn').title=row.name+' · Open case list';text('date',pretty(row.anchor)+' IST');
  text('type',m.phase==='held'?'First 100 · '+row.method:(m.priority?'Priority':'Revised')+' · '+m.method);
  const picker=$('source');picker.replaceChildren();
  for(const [t] of row.five.filter(b=>b[0]<row.anchor).reverse())picker.add(new Option(stamp(t).slice(5),t));
  $('notes').value=edit.notes;
  $('prev').disabled=$('next').disabled=queue.length<2;
  status(saved.has(row.key)?receipt():online?'Project connected':'Browser only',saved.has(row.key)?'good':'');
  try{localStorage.setItem(storageKey+'-last',row.key);}catch{}
  synchronize();reflect();explain();fitView();$('edit').querySelector('.form').scrollTop=0;
}
async function go(delta){
  if(!ready||!await persist(false))return;
  const idx=queue.indexOf(current);
  loadCase(queue[(idx+delta+queue.length)%queue.length]);
}
$('next').onclick=()=>go(1);$('prev').onclick=()=>go(-1);
$('save').onclick=()=>persist();
$('advance').onclick=async()=>{
  if(edit.verdict==='pending'){
    text('warning','Choose Keep, Reject or Unsure. Save stores a draft without a decision.');
    $('warning').hidden=false;$('warning').scrollIntoView({block:'nearest'});return;
  }
  if(!await persist())return;
  const idx=queue.indexOf(current), remaining=[...queue.slice(idx+1),...queue.slice(0,idx)].find(r=>!saved.has(r.key)||saved.get(r.key).verdict==='pending');
  if(remaining)loadCase(remaining);
  else{status('Queue complete','good');openList();}
};
for(const b of document.querySelectorAll('[data-v]'))b.onclick=()=>{
  edit.verdict=edit.verdict===b.dataset.v?'pending':b.dataset.v;changed();};
for(const b of document.querySelectorAll('[data-t]'))b.onclick=()=>{edit.trade=b.dataset.t;changed();};
$('notes').oninput=()=>{edit.notes=$('notes').value;changed();};
for(const k of ['high','low']) {
  $(k).oninput=()=>{delete edit.pair;edit.zone[k]=$(k).valueAsNumber;changed(true);if(allowed(current,edit))paint();};
  $(k).onchange=()=>{if(allowed(current,edit)){$(k).value=money(edit.zone[k]);paint();}};
}
$('source').onchange=()=>{setZone({...edit.zone,source:+$('source').value});frame=5;fitView();};
$('long').onclick=()=>setZone({...edit.zone,side:'long'});
$('short').onclick=()=>setZone({...edit.zone,side:'short'});
$('revert').onclick=()=>{setAction('');setZone(startingZone(current));frame=5;fitView();};
function snap(whole){
  const z=edit.zone,b=current.five.find(o=>o[0]===z.source);
  const low=whole||z.side==='long'?b[3]:Math.max(b[1],b[4]);
  const high=whole||z.side==='short'?b[2]:Math.min(b[1],b[4]);
  if(high<=low){text('warning','This candle has no wick on the chosen side.');$('warning').hidden=false;return;}
  setZone({...z,low,high});
}
$('wick').onclick=()=>snap(false);$('whole').onclick=()=>snap(true);
$('half').onclick=()=>{
  const z=edit.zone,[,,h,l]=current.five.find(o=>o[0]===z.source);
  const width=Math.ceil(Math.round((h-l)*100)/2)/100;
  if(!width)return;
  setZone({...z,low:z.side==='long'?l:round(h-width),high:z.side==='long'?round(l+width):h});
};
$('alt').onchange=$('compare').onchange=()=>{reflect();if($('alt').checked)frame=5;fitView();};
$('original').onchange=()=>{reflect();fitView();};
$('useAlt').onclick=()=>{setZone(comparison());$('alt').checked=false;$('original').checked=!zoneEqual(edit.zone,current.zone);reflect();frame=5;fitView();};
function tool(name){if(frame!==5){frame=5;fitView();}setAction(action===name?'':name);}
$('draw').onclick=()=>tool('draw');$('pick').onclick=()=>tool('source');
function pairTool(mode){
  tool(mode);
  if(action){fitView('source');$('viewport').scrollIntoView({block:'nearest'});}
}
$('tips').onclick=()=>pairTool('tips');
$('pairBars').onclick=()=>pairTool('pair');
function renderList(){
  const q=$('search').value.toLowerCase().trim(),mode=$('batch').value,filter=$('filter').value,pattern=$('pattern').value,side=$('direction').value;
  const subset=rows.filter(r=>{
    const v=saved.get(r.key)??initial(r);
    const m=modelFor(r);
    return (mode==='all'||rankQueue(r,mode)||r.kind===mode||mode==='alternatives'&&r.alternative||mode==='eligible'&&r.eligible||
      mode==='priority'&&m.priority||mode==='revised'&&m.phase==='new'||mode==='original100'&&m.phase==='held'||
      mode==='different'&&m.phase!=='held'&&m.changed)
      &&(filter==='all'||v.verdict===filter||filter==='changed'&&!zoneEqual(v.zone,startingZone(r))||filter==='notes'&&v.notes.trim())
      &&(pattern==='all'||r.category===pattern)&&(side==='all'||v.zone.side===side)
      &&[r.name,stamp(r.anchor),r.session,r.method,v.notes].join(' ').toLowerCase().includes(q);
  });
  text('matches',subset.length+' cases · Select a row to review this queue');
  const area=$('caseList');area.replaceChildren();
  for(const r of subset){
    const entry=saved.get(r.key)??initial(r),z=entry.zone,btn=document.createElement('button');
    if(current===r)btn.className='current';
    for(const [i,value] of [r.kind==='journal'?'J '+r.name:r.name,stamp(r.anchor),label(z.side),r.category,
      money(z.low)+' – '+money(z.high),statusLabel[entry.verdict]+(!zoneEqual(z,startingZone(r))?' *':'')].entries()){
      const el=document.createElement('span');el.textContent=value;
      if(i===2)el.className=z.side==='long'?'up':'down';btn.append(el);
    }
    btn.onclick=()=>{queue=subset;$('library').close();loadCase(r);};
    area.append(btn);
  }
}
async function openList(){
  if(!ready||!await persist(false))return;
  renderList();$('library').showModal();
  $('caseList').querySelector('.current')?.scrollIntoView({block:'nearest'});
}
$('browse').onclick=$('caseBtn').onclick=openList;
function startQueue(mode){
  const item=rows.find(r=>r.kind==='proposal'&&r.name===mode);
  if(item){
    const phase=modelFor(item).phase;
    queue=rows.filter(r=>modelFor(r).phase===phase);
    $('batch').value=phase==='held'?'original100':'revised';
    loadCase(item);
    if(phase==='held'&&!zoneEqual(edit.zone,modelFor(item).zone)){
      $('alt').checked=true;reflect();fitView();
    }
    return;
  }
  const selected=rows.filter(r=>rankModes.includes(mode)?rankQueue(r,mode):mode==='priority'?modelFor(r).priority:mode==='next'?modelFor(r).phase==='new':
    mode==='journal'?r.kind==='journal':true);
  if(!selected.length)return;
  queue=selected;
  $('batch').value=mode==='next'?'revised':mode;
  loadCase(queue.find(pending)??queue[0]);
}
$('priority').onclick=async()=>{
  if(!ready||!await persist(false))return;
  const mode=$('priority').getAttribute('aria-pressed')==='true'?'all':'priority';
  history.replaceState(null,'','#'+mode);
  startQueue(mode);
};
for(const el of document.querySelectorAll('.filters input,.filters select'))el.oninput=renderList;
$('clear').onclick=()=>{$('search').value='';for(const el of document.querySelectorAll('.filters select'))el.value='all';renderList();};
for(const el of document.querySelectorAll('.close'))el.onclick=()=>el.closest('dialog').close();
$('backup').onclick=()=>{text('importResult','');$('files').showModal();};
$('export').onclick=()=>{
  const records=new Map(saved);
  if(dirty&&allowed(current,edit))records.set(current.key,edit);
  const output={version:1,batch:data.digest,records:[...records.values()]};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:'application/json'}));
  a.download='tickspire-zone-reviews-'+new Date().toISOString().slice(0,10)+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  text('importResult',output.records.length+' records exported.');
};
$('import').onclick=()=>$('importFile').click();
$('importFile').onchange=async()=>{
  const f=$('importFile').files[0];if(!f)return;
  let n=0;
  try{
    if(!await persist(false))throw Error('Resolve the current draft first.');
    if(f.size>16e6)throw Error('Backup too large.');
    const input=JSON.parse(await f.text());
    if(input.batch!==data.digest||!Array.isArray(input.records)||input.records.length>rows.length||
       new Set(input.records.map(x=>x.key)).size!==input.records.length||
       !input.records.every(r=>allowed(mapping.get(r.key),r)))throw Error('Invalid review file or different dataset.');
    for(const r of input.records){
      if(saved.has(r.key))continue;
      const value=await writeRecord({...r,revision:0});saved.set(r.key,value);n++;
    }
    text('importResult',n+' restored, '+(input.records.length-n)+' skipped.');
  }catch(e){text('importResult',n+' restored. '+e.message);}
  finally{$('importFile').value='';updateProgress();if(!dirty)loadCase(current);}
};
async function boot(){
  $('edit').inert=true;
  $('progress').max=rows.length;
  for(const k of new Set(rows.map(r=>r.category)))$('pattern').add(new Option(k,k));
  let last;
  try{last=localStorage.getItem(storageKey+'-last');}catch{}
  text('storage',online?'Changes autosave. Choose Keep after your last adjustment to confirm the zone.':'Browser storage only. Export your feedback to share it.');
  text('fileInfo',online?'Reviews are stored in private/zone-feedback.jsonl in this project.':'This file saves only in this browser. Open the project launcher to save directly to the project, or export JSON and restore it there.');
  try{
    const store=online?await (await fetch('/reviews',{cache:'no-store'})).json():JSON.parse(localStorage.getItem(storageKey)||'null');
    if(store){
      if(store.batch!==data.digest||!store.records.every(v=>allowed(mapping.get(v.key),v)))throw Error('Saved reviews do not match this set.');
      for(const v of store.records)saved.set(v.key,v);
    }
    ready=true;$('edit').inert=false;
  }catch(e){text('storage','Loading failed. Reload the page before editing. '+e.message);}
  const mode=location.hash.slice(1);
  updateProgress();
  if(['priority','next','journal',...rankModes].includes(mode)||rows.some(r=>r.kind==='proposal'&&r.name===mode))startQueue(mode);
  else loadCase((mapping.has(last)&&pending(mapping.get(last))?mapping.get(last):rows.find(pending))??mapping.get(last)??rows[0]);
  if(!ready)status('Storage unavailable','error');
}
window.addEventListener('hashchange',async()=>{
  const mode=location.hash.slice(1);
  if(ready&&(['priority','next','journal','all',...rankModes].includes(mode)||rows.some(r=>r.kind==='proposal'&&r.name===mode))&&await persist(false))startQueue(mode);
});

import test from 'node:test';import assert from 'node:assert/strict';import {mergeCandles,seriesChange,quickPosition,replayBars,drawingVisible,drawingHistory,normalizeDrawings,parseWorkspace} from '../lib/workspace.mjs';import {indicator} from '../lib/indicators.mjs';import {openStore} from '../server/db.mjs';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const b=(time,close=100)=>({time,open:close,high:close+1,low:close-1,close});
test('refresh and older pages merge without losing concurrent corrections',()=>{const current=[b(120),b(180,101)];assert.deepEqual(mergeCandles(current,[b(60),b(120,90)],'older'),[b(60),...current]);assert.deepEqual(mergeCandles(current,[b(180,102),b(240)],'refresh'),[b(120),b(180,102),b(240)]);});
test('tail append and replacement are distinct from historical corrections',()=>{const old=[b(60),b(120)];assert.equal(seriesChange(old,[b(60),b(120,101),b(180)]),'tail');assert.equal(seriesChange(old,[b(30),...old]),'replace');assert.equal(seriesChange(old,[b(60,102),b(120)]),'replace');assert.equal(seriesChange(old,[b(60)]),'replace');});
test('position presets produce correct long and short with month boundary support',()=>{const t=Date.UTC(2026,0,1)/1000;assert.deepEqual(quickPosition('long',4000,3,7,t,'5m').map(x=>x.price),[4000,3997,4021]);assert.deepEqual(quickPosition('short',4000,3,5,t,'1M').map(x=>x.price),[4000,4003,3985]);assert.equal(quickPosition('long',4000,0,7,t,'5m'),null);});
test('replay never returns candles after the cursor and filters future drawings',()=>{const bars=[b(60),b(120),b(180)];assert.deepEqual(replayBars(bars,120),bars.slice(0,2));assert.equal(drawingVisible({points:[{time:180}]},'5m',120),false);assert.equal(drawingVisible({hidden:true,points:[]},'5m'),false);assert.equal(drawingVisible({frameOnly:'1m',points:[]},'5m'),false);});
test('drawing undo redo and new edit invalidates redo',()=>{let s={past:[],present:[],future:[]};s=drawingHistory(s,{type:'set',value:[1]});s=drawingHistory(s,{type:'set',value:[2]});s=drawingHistory(s,{type:'undo'});assert.deepEqual(s.present,[1]);s=drawingHistory(s,{type:'redo'});assert.deepEqual(s.present,[2]);s=drawingHistory(s,{type:'undo'});s=drawingHistory(s,{type:'set',value:[3]});assert.deepEqual(s.future,[]);});
test('workspace import rejects malformed drawing anchors',()=>{assert.throws(()=>normalizeDrawings([{id:'a',type:'box',points:[]}]),/Invalid/);const [d]=normalizeDrawings([{id:'a',type:'horizontal',points:[{time:60,price:100}],color:'bad'}]);assert.equal(d.color,'#d6aa60');});
test('new indicators produce finite values and warm up correctly',()=>{const bars=Array.from({length:35},(_,i)=>b((i+1)*60,100+i));for(const id of ['WMA','CCI','MOM','WILL','KC']){const result=indicator(id,bars,5);assert.ok(result.length);assert.ok(result.every(x=>x.data.length&&x.data.every(p=>Number.isFinite(p.value))));}assert.equal(indicator('WMA',bars,3)[0].data[0].value,101+1/3);assert.equal(indicator('MOM',bars,5)[0].data[0].value,5);});
test('seek skips empty weekends or sparse windows without fabricating candles',()=>{const dir=mkdtempSync(join(tmpdir(),'aurum-seek-'));const s=openStore(dir);try{const t=Date.UTC(2026,0,1)/1000;s.ingest({time:t,price:4000,receivedAt:t*1000,raw:{}});const before=t+86400*5;assert.equal(s.candles('5m',3,before).length,0);assert.equal(s.candles('5m',3,before,true)[0].time,t);}finally{s.db.close();rmSync(dir,{recursive:true,force:true});}});

test('older paging slides backward preserving older bars past max while refresh keeps newest',()=>{
 const bars=[b(60),b(120),b(180)];
 assert.deepEqual(mergeCandles(bars,[b(30)],'older',3).map(x=>x.time),[30,60,120]);
 assert.deepEqual(mergeCandles(bars,[b(240)],'refresh',3).map(x=>x.time),[120,180,240]);
});

test('drawingHistory init clears past so mount hydration cannot be undone away',()=>{
 let s={past:[],present:[1],future:[2]};
 s=drawingHistory(s,{type:'init',value:[10]});
 assert.deepEqual(s,{past:[],present:[10],future:[]});
});

test('parseWorkspace isolates corrupt drawings without wiping valid settings or drawings',()=>{
 const raw=JSON.stringify({
  frame:'15m',theme:'dark',account:2500,
  indicators:[{id:'EMA',period:9999},{id:'FAKE',period:10}],
  alerts:[{id:'a1',direction:'above',price:4000},{id:'bad',direction:'above',price:-5}],
  drawings:[{id:'bad',type:'box',points:[]},{id:'good',type:'horizontal',points:[{time:60,price:4050}],color:'#2563eb'}]
 });
 const res=parseWorkspace(raw);
 assert.equal(res.droppedDrawings,1);
 assert.equal(res.data.frame,'15m');
 assert.equal(res.data.theme,'dark');
 assert.equal(res.data.account,2500);
 assert.deepEqual(res.data.indicators,[{id:'EMA',period:500}]);
 assert.deepEqual(res.data.alerts,[{id:'a1',direction:'above',price:4000}]);
 assert.equal(res.data.drawings.length,1);
 assert.equal(res.data.drawings[0].id,'good');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {canEnter,rules} from '../lib/xau-zone-bot.mjs';
import {pair,draw,sourceFields} from '../research/xau-independent/selection/origins.mjs';
import {classify,selectTarget} from '../research/xau-independent/selection/target.mjs';
import {outcome,obstacleFields,resultFields} from '../research/xau-independent/selection/obstacle.mjs';
import {compile} from '../research/xau-independent/selection/model.mjs';
const root=new URL('../research/xau-independent/',import.meta.url);
const text=name=>readFileSync(new URL(name,root),'utf8');
const archive='private/selection-4/';
const optional=name=>({skip:!existsSync(new URL(archive+name,root))&&'Private replay files required'});
const read=n=>JSON.parse(text(archive+n));
const history=[[105,106,104,105],[104,105,103,104],[103,103.1,101,101.4],[101.3,103.5,100.6,103.2],[103.2,105,103,104.8]]
  .map(([open,high,low,close],j)=>({time:3600+j*300,open,high,low,close}));
test('an independent pair uses the first source and waits for the final M5 close on either side',()=>{
  for(const side of ['long','short']){
    const hist=side==='long'?history:history.map(b=>({time:b.time,open:210-b.open,high:210-b.low,low:210-b.high,close:210-b.close}));
    assert.equal(pair(hist.slice(0,4),side),null);
    const first=pair(hist,side);
    assert(first.paired&&!first.armed);
    assert.equal(first.time,hist[2].time);
    assert.equal(first.bodyTime,hist[3].time);
    assert.equal(first.formed,hist[4].time+300);
    const book={hist,pivots:[]},result={formed:[]};
    draw(book,result,{});
    assert.equal(result.formed.length,1);
    assert.equal(result.formed[0].variant,'Paired reversal');
    // The deeper second wick extends only the far edge. The near
    // edge remains at the first source, before the departure.
    assert.equal(result.formed[0].low,side==='long'?hist[3].low:hist[2].low);
    assert.equal(result.formed[0].high,side==='long'?hist[2].high:hist[3].high);
  }
});
test('a tail alone, a gap or a later lower low cannot validate the earlier candle',()=>{
  for(const [i,patch] of [[3,{close:101.32}],[4,{low:100}],[4,{time:5400}],[3,{low:96}],[2,{close:103}]]){
    const h=structuredClone(history);Object.assign(h[i],patch);
    assert.equal(pair(h,'long'),null);
  }
});
const base={target:x=>x[0]},fit={obstacle:()=>.05};
const pivot=(d,size,side,clear=1)=>{
  const x=Array(28).fill(0);
  x[0]=Math.log1p(d);x[3]=Math.log1p(size);x[8]=clear;x[10]=Math.log1p(2.1);x[14]=1;
  return {time:d*300,price:100+(side==='long'?d:-d),x};
};
test('ignore broken and minor pivots while respecting a nearer defended swing and protected shelf',()=>{
  for(const side of ['long','short']){
    const rows=[pivot(1,9,side,0),pivot(2,1,side),pivot(4,5,side),pivot(9,7,side)];
    assert.deepEqual(classify(rows,base,fit).map(r=>r.major),[false,false,true,true]);
    const goal=selectTarget(rows,side,null,base,fit);
    assert.equal(goal.price,rows[2].price);
    assert.equal(goal.minor.length,2);
    assert.equal(goal.opposition.length,0);
    assert.deepEqual(selectTarget([...rows].reverse(),side,null,base,fit),goal);
    const shelf={...pivot(3,2,side),protected:true};
    assert.equal(selectTarget(rows,side,shelf,base,fit).price,shelf.price);
    assert.equal(selectTarget([rows[0]],side,null,base,fit),null);
  }
});
test('obstacle teaching excludes missing, ambiguous and censored paths and handles both signs',()=>{
  for(const side of ['long','short']){
    function label(...path){
      const rows=[{time:0},...path.map(([time,high,low,close])=>({time,bar:side==='long'?
        {high,low,close}:{high:200-low,low:200-high,close:200-close}}))];
      return outcome(rows,0,side,100,1);
    }
    assert.equal(label([60,100.4,99.6,100]),0);
    assert.equal(label([60,100.1,98.6,98.9]),1);
    assert.equal(label([60,100,99.5,99.8],[120,99.8,98.6,99.2]),1);
    assert.equal(label([60,100.45,98,99]),null);
    assert.equal(label([60,100.02,98.6,99.1]),null);
    assert.equal(label([120,100.45,99.2,100]),null);
    assert.equal(label([60,99.7,98,99]),null);
  }
});
test('model schema, order, fold dimensions and finite coefficients are checked at inference',()=>{
  const fields={source:sourceFields,obstacle:obstacleFields,result:resultFields};
  const all=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.map(()=>.1)]));
  const raw={fields,version:4,digest:'a'.repeat(64),folds:{all}};
  const m=compile(raw);
  assert.throws(()=>m.obstacle([1]));
  assert.throws(()=>compile({...raw,fields:{...fields,result:[...fields.result].reverse()}}));
  assert.throws(()=>compile(raw,'absent'));
  all.source[0]=NaN;
  assert.throws(()=>compile(raw));
  assert(Number.isFinite(m.source(sourceFields.map(()=>1))));
});
test('selection queues link to the saved review batch and original M5 sources',()=>{
  const data=JSON.parse(text('editor-data.json')),layer=JSON.parse(text('editor-selection.json'));
  const rows=Object.entries(layer.rows);
  assert.equal(layer.batch,data.digest);
  assert.equal(rows.length,123);
  assert.equal(rows.filter(([,r])=>r.custom).length,29);
  assert.equal(rows.filter(([,r])=>r.custom&&!r.matched).length,16);
  for(const [k,r] of rows){
    const ref=data.rows.find(x=>x.key===k);
    assert(ref);
    if(r.zone){
      assert(r.formed<=ref.anchor&&r.zone.source<r.formed);
      assert(ref.five.some(b=>b[0]===r.zone.source)&&r.zone.low<r.zone.high);
    }
  }
  for(const name of ['selection','reviewed','unmatched'])assert(text('editor-template.html').includes('value="'+name+'"'));
});
test('every frozen next-open and stressed fill obeys the order of evidence, hours, 2R and risk constraints',optional('results.json'),()=>{
  const {ledger,signature}=read('results.json');
  assert.equal(signature,createHash('sha256').update(JSON.stringify(read('lock.json'))).digest('hex'));
  assert.equal(ledger.filter(t=>t.name==='both'&&t.protocol==='nextOpen').length,64);
  const days=new Map();
  for(const t of ledger){
    assert(t.formed<=t.anchorTime&&t.anchorTime+420<=t.confirmed&&t.targetTime+300<=t.confirmed);
    assert(t.entryTime===t.confirmed&&t.confirmed===t.signal.time+60&&canEnter(t.confirmed));
    const s=t.side==='long'?1:-1;
    assert(s*(t.signal.close-t.prior)>0&&s*(t.signal.close-t.signal.open)>0);
    assert(s*(t.entry-t.sl)>0&&s*(t.tp-t.entry)>0);
    assert(Math.abs(t.rr-(t.tp-t.entry)/(t.entry-t.sl))<1e-7);
    assert(t.rr>=2-1e-9&&t.risk<=rules.maxRisk+1e-8);
    const k=[t.name,t.protocol,t.year,Math.floor((t.entryTime+19800)/86400)].join('/');
    days.set(k,(days.get(k)??0)+1);
    assert(days.get(k)<=rules.daily);
  }
});
test('offline replay switches groups and renders every record at four scales without exposing masked results',optional('trade-review.html'),()=>{
  const html=text(archive+'trade-review.html');
  assert(!/<script[^>]+src=|<link[^>]+href=/i.test(html));
  const nodes=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([,key])=>[key,{setAttribute(){},value:''}]));
  nodes.tape.textContent=html.split('id="tape">')[1].split('</script>')[0];
  nodes.group.value='fresh';
  const js=html.split('<script>')[1].split('</script>')[0];
  assert.equal(js,text('selection/book-client.js'));
  const ctx=vm.createContext({document:{getElementById:id=>nodes[id]}});
  vm.runInContext(js,ctx);
  for(const [group,count] of [['fresh',64],['diff',7],['only',51],['lessons',175]]){
    nodes.group.value=group;nodes.group.onchange();
    assert.equal(vm.runInContext('rows.length',ctx),count);
    for(let i=0;i<count;i++){
      nodes.pick.value=String(i);nodes.pick.onchange();
      for(const key of ['origin','setup','trigger','exitBars']){
        nodes[key].onclick();
        assert.match(nodes.chart.innerHTML,/<svg/);
        assert.doesNotMatch(nodes.chart.innerHTML+nodes.steps.innerHTML,/NaN|Infinity|undefined/);
      }
    }
  }
  nodes.mask.checked=true;nodes.mask.onchange();
  assert(nodes.exitBars.disabled&&nodes.verdict.disabled);
  assert.equal(nodes.outcome.textContent,'Outcome hidden');
  assert.doesNotMatch(nodes.pick.innerHTML,/Unresolved|[+-]\d+\.\d+R/);
  assert.doesNotMatch(nodes.steps.innerHTML,/target reached|stop reached|best move/i);
  nodes.prev.onclick();nodes.next.onclick();nodes.setup.onclick();
  assert.doesNotMatch(nodes.chart.innerHTML,/NaN|Infinity|undefined/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFlow, deltaSeries, detectRejections, distribution, flowSettings, quoteDivergences, valueArea } from '../lib/order-flow.mjs';
import { readMarketWorkspace, updatePane } from '../lib/market-workspace.mjs';
import { createProfileReader, readQuery } from '../server/order-flow.mjs';

test('MT5 sessions preserve price activity and count a TPO only once per block',()=>{
  const result=distribution([{rows:[[100,8,2],[100,3,-1],[101,4,0]]},{rows:[[101,5,5],[103,1,-1]]}],.5,.7);
  assert.equal(result.volume.total,21);
  assert.deepEqual(result.rows.map(r=>r.tpo),[1,2,0,1]);
  assert.deepEqual(result.rows.map(r=>r.net),[1,5,0,-1]);
  assert.equal(result.volume.poc,50);
  assert.equal(result.time.poc,50.5);
  assert.equal(result.volume.high,51);
  assert.equal(result.volume.low,50);
  assert.equal(valueArea([{n:0}],'n',.7),null);
});

test('POC ties favor the center then lower row. Areas expand to the stronger side',()=>{
  const rows=[2,3,3,1].map((n,i)=>({low:i,high:i+1,n}));
  assert.deepEqual(valueArea(rows,'n',.70),{peak:1,poc:1,total:9,from:0,to:2,low:0,high:3});
});

test('profile settings remain independent after serialization and reject bad values',()=>{
  let desk=readMarketWorkspace({layout:'columns'});
  desk=updatePane(desk,'flow',{profile:true,tpo:true,delta:true,zones:true,mode:'fixed',width:1,from:500,to:640});
  const saved=readMarketWorkspace(JSON.parse(JSON.stringify(desk)));
  assert.equal(saved.panes[0].flow.from,500);
  assert.equal(saved.panes[0].flow.zones,true);
  assert.equal(saved.panes[1].flow.profile,false);
  assert.equal(flowSettings({width:-1}).width,0);
  assert.equal(flowSettings({mode:'bad'}).mode,'session');
  assert.equal(flowSettings(null,'Volume footprint').delta,true);
});

test('delta preserves chart timestamps, includes offscreen history and resets at gaps',()=>{
  const data={start:0,end:480,delta:[[0,5],[30,-1],[60,-2],[120,4],[210,7],[240,5],[300,-3],[360,6]],starts:[0,300],gaps:[120]};
  const bars=[60,120,180,240,300,360].map(time=>({time}));
  const series=deltaSeries(data,bars,'1m',true);
  assert.deepEqual(series.map(p=>p.time),bars.map(b=>b.time));
  assert.deepEqual(series.map(p=>p.value),[2,undefined,7,12,-3,3]);
  assert.deepEqual(deltaSeries(data,bars,'1m',false).map(p=>p.value),[-2,undefined,7,5,-3,6]);
  assert.deepEqual(deltaSeries({...data,delta:[]},bars,'1m',true),[]);
});

test('developing candles cannot confirm rejections, retests or breaks during replay',()=>{
  const area={low:100,high:110};
  const bars=[
    {time:0,open:105,low:99,high:106,close:103},
    {time:1800,open:103,low:100,high:108,close:107},
    {time:3600,open:107,low:97,high:109,close:98}];
  const read=end=>detectRejections(bars,area,end,0);
  assert.deepEqual(read(1799),[]);
  assert.equal(read(1800)[0].follow,null);
  assert.equal(read(3600)[0].follow,true);
  assert.equal(read(3600)[0].retest,3600);
  assert.equal(read(5399)[0].broken,null);
  assert.equal(read(5400)[0].broken,5400);
  assert.deepEqual(detectRejections(bars,null,5400,0),[]);
});

test('missing or mismatched prior basis suppresses zones and incomplete minutes suppress divergent pivots',()=>{
  const bars=[1,4,1,6,2].map((high,i)=>({time:i*1800,high,low:0,open:1,close:1,delta:-1,rows:[[1,5,0]]}));
  assert.equal(quoteDivergences(bars,8999).length,0);
  assert.deepEqual(quoteDivergences(bars,9000),[{time:9000,price:6,up:false}]);
  const data={bars,start:0,session:0,end:9000,width:1,gaps:[3600],basis:'bid',delta:[],reference:{bars,basis:'tick-m1'}};
  const result=analyzeFlow(data,flowSettings({zones:true,divergences:true,delta:true}));
  assert.equal(result.prev,null);
  assert.deepEqual(result.signals,[]);
  assert.deepEqual(result.events,[]);
});

test('flow routes bound history reads and coalesce requests per feed', async()=>{
  const now=1_800_000_000;
  for(const query of ['width=Infinity','mode=unsafe','mode=visible&start=1','mode=fixed&start=1&end=1','mode=fixed&start=-1&end=90','mode=fixed&start=1&end=604802']){
    assert.throws(()=>readQuery(new URLSearchParams(query),now),{status:400});
  }
  assert.equal(readQuery(new URLSearchParams('end='+(now+30)),now).end,now);
  let calls=0;
  const read=createProfileReader({call:async request=>{calls++;return request.feed;}});
  const a={feed:'a',symbol:'XAUUSD'};
  const params=new URLSearchParams('mode=fixed&start=100&end=200');
  assert.deepEqual(await Promise.all([read(a,params),read(a,params),read({...a,feed:'b'},params)]),['a','a','b']);
  assert.equal(calls,2);
});

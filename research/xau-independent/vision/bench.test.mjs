import {readFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {file,get} from './io.mjs';
import {compile} from './portable.mjs';
import {carryDemand} from './carry.mjs';

test('A discontinuity inside the launch never qualifies as a defended weekend base',()=>{
  const a={open:12,close:12,high:13,low:11};
  const prefix=Array.from({length:12},()=>a);
  const rows=[...prefix,{...a,low:10},a,{...a,low:10.1},
    {...a,open:12,high:15,close:14},{...a,open:14,high:17,close:16,low:14}];
  const continuous=rows.map((b,i)=>({...b,time:i*300}));
  assert.equal(carryDemand(continuous).length,0);
  const after=continuous.concat({...a,time:24*3600});
  assert.equal(carryDemand(after).length,1);
  assert.equal(carryDemand(after.filter((v,i)=>i!==13)).length,0);
});
test('A closed window does not carry an invalidated demand floor',()=>{
  const inputs=Array.from({length:12},()=>({open:5,high:7,low:4,close:5}));
  const legs=[[4,5,1,4],[4,6,3,4],[5,6,1,4],[4,10,3,8],[9,14,8,13],[12,12,.2,.5]];
  const h=inputs.concat(legs.map(([open,high,low,close])=>({open,high,low,close})))
    .map((b,i)=>({...b,time:i*300}));
  h.push({...h[0],time:100000});
  assert.equal(carryDemand(h).length,0);
});
test('Missing and ambiguous labels are excluded from the fitting rows', {skip:!existsSync(file('reviews.gz'))},()=>{
  const {meta}=get('manifest.json');
  const data=JSON.parse(gunzipSync(readFileSync(file('reviews.gz'))));
  assert.equal(data.length,meta.length);
  const fit=meta.map((m,i)=>[m,data[i]]).filter(([m])=>m.role==='fit');
  assert.equal(new Set(fit.map(([m])=>m.g)).size,93);
  assert(meta.every((m,i)=>m.role==='fit'?data[i][1]>=0:data[i][1]===-1));
  assert.equal(meta.filter(m=>m.role==='later').length,30);
  for(const [m,[[bars,opts],y]] of fit){
    assert.equal(bars.at(-1).at(-1),0);
    assert.equal(opts.length,m.options.length);
    assert(y===4||y<opts.length);
  }
});
test('The isolated portable rehearsal treats option order symmetrically', {skip:!existsSync(file('rehearsal.json'))},()=>{
  const weights=get('rehearsal.json'),rank=compile(weights),data=get('adapt.json');
  assert.deepEqual(data.inputs.slice(-2).map(r=>r.id),['43','44']);
  for(const {input:[history,opts]} of data.inputs){
    const a=rank([history,opts],0),b=rank([history,[...opts].reverse()],opts.length-1);
    assert.equal(a.choice,opts.length-1-b.choice);
    for(let i=0;i<opts.length;i++)assert(Math.abs(a.scores[i]-b.scores[opts.length-1-i])<1e-9);
  }
  weights.std[0]=0;
  assert.throws(()=>compile(weights));
});

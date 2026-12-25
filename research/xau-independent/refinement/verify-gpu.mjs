// Validate a private Colab export and keep it separate from the frozen replay.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {hash,load,local,save,data} from './snapshot.mjs';
import {compareOptions} from './alternatives.mjs';
import {compile} from './engine.mjs';

function verify(bytes,expected){
  assert.match(expected,/^[a-f0-9]{64}$/);
  assert.equal(hash(bytes),expected,'Check the SHA-256 printed by the training cell');
  const {primary,secondary}=JSON.parse(bytes);
  const baseline=load('cpu.json'),alt=load('comparisons.json');
  assert.match(primary.device,/NVIDIA|Tesla/);
  let count=0,maxError=0;
  for(const [a,b] of [[primary,baseline],[secondary,alt]]){
    for(const key of ['version','digest','fields'])assert.deepEqual(a[key],b[key]);
    assert.deepEqual(Object.keys(a.folds),Object.keys(b.folds));
    for(const [fold,heads] of Object.entries(b.folds)){
      assert.deepEqual(Object.keys(a.folds[fold]),Object.keys(heads));
      for(const [head,weights] of Object.entries(heads)){
        const gpu=a.folds[fold][head];
        assert.equal(gpu.length,weights.length);
        for(const [i,w] of weights.entries()){
          assert(Number.isFinite(gpu[i]));
          maxError=Math.max(maxError,Math.abs(w-gpu[i]));
          count++;
        }
      }
    }
  }
  assert(maxError<1e-8);
  const frozen=new Map(load('evaluation.json').results.map(r=>[r.key,r.month]));
  const lookup=JSON.parse(readFileSync(new URL('../editor-suggestions.json',import.meta.url)));
  for(const row of data.rows){
    const fold=frozen.get(row.key)??'all',shown=lookup.rows[row.key];
    const result=compareOptions(row,compile(primary,fold),secondary.folds[fold]);
    assert.deepEqual([result.primary.zone,result.custom,result.other],[shown.zone,shown.custom,shown.other]);
  }
  const result={device:primary.device,sha256:expected,coefficients:count,maxError,identicalViews:data.rows.length};
  const dest=local('gpu.json');
  if(existsSync(dest))assert.equal(hash(readFileSync(dest)),expected);
  else writeFileSync(dest,bytes,{flag:'wx'});
  save('parity.json',result);
  console.log(result);
  return result;
}

const [input,expected]=process.argv.slice(2);
if(input!=='--paste'){
  verify(readFileSync(input),expected);
}else{
  // One-use local import for browsers that do not save a Colab file download.
  assert.match(expected,/^[a-f0-9]{64}$/);
  const host='127.0.0.1';
  const server=createServer(async(req,res)=>{
    const address=host+':'+server.address().port;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    if(req.headers.host!==address||req.url!=='/'){res.writeHead(404).end();return;}
    if(req.method==='GET'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end('<title>Tickspire • Verify Colab export</title><main style="max-width:44rem;margin:4rem auto;font:17px system-ui"><h1>Verify Colab export</h1><p>Paste the complete model JSON from the training output. The importer checks the file hash, all weights and all chart suggestions. Paper trading stays unchanged.</p><form method="post"><label>Colab JSON<br><textarea name="model" required rows="10" style="width:100%"></textarea></label><p><button>Verify and save locally</button></p></form></main>');
      return;
    }
    if(req.method!=='POST'||req.headers.origin!=='http://'+address){res.writeHead(403).end();return;}
    try{
      let body='';
      for await(const part of req){body+=part;if(body.length>150000)throw Error('Too large');}
      const bytes=Buffer.from(new URLSearchParams(body).get('model').trim());
      const result=verify(bytes,expected);
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      res.end('Model verified and saved locally. '+JSON.stringify(result));
      server.close();
    }catch(e){
      console.error(e.message);
      res.writeHead(400).end('Verification failed. Check the export and the printed hash.');
    }
  });
  server.listen(0,host,()=>console.log('http://'+host+':'+server.address().port+'/'));
  setTimeout(()=>server.close(),300000).unref();
}

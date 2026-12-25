import {file,get,digest} from './io.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const code=n=>readFileSync(new URL(n,import.meta.url),'utf8').split('if __name__')[0];
const raw=readFileSync(file('input.gz')),sha=get('manifest.json').digest;
assert.equal(digest(gunzipSync(raw)),sha);
const cells=[];
function add(src,kind='code'){
  cells.push({cell_type:kind,metadata:{id:'selection-'+cells.length},source:src.split(/(?<=\n)/),
    ...(kind==='code'?{execution_count:null,outputs:[]}:{})});
}
add('# Tickspire • Independent source and target training\nThree separate decisions on anonymized features. Select the original candle at a return, estimate opposing level strength, and study the outcomes of simulated examples. The outcome head is advisory. No broker or personal notes.','markdown');
add('import base64, torch\nassert torch.cuda.is_available(), "Select GPU first"\nprint(torch.cuda.get_device_name())');
add(code('../ranking/fit.py')+'\n'+code('fit.py'));
const data=raw.toString('base64');
add('packed=(\n'+data.match(/.{1,8000}/g).map(s=>'"'+s+'"').join('\n')+'\n)\ninputs=base64.b64decode(packed)\nassert hashlib.sha256(gzip.decompress(inputs)).hexdigest()=="'+sha+'"');
add(`model=train(inputs,'cuda')
dest=Path("tickspire-selection-${sha.slice(0,10)}.json")
dest.write_text(json.dumps(model,separators=(',',':'),allow_nan=False))
sha=hashlib.sha256(dest.read_bytes()).hexdigest()
print("Training finished",model['device'],dest.name,len(model['folds']),sha)
`);
add('print(sha+"."+base64.b64encode(gzip.compress(dest.read_bytes())).decode())');
const dest=file('Tickspire-selection-'+sha.slice(0,10)+'.ipynb');
writeFileSync(dest,JSON.stringify({nbformat:4,nbformat_minor:0,metadata:{accelerator:'GPU',colab:{gpuType:'L4'},
  kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells}));console.log(dest.href);

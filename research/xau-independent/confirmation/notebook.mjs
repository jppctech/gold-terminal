import {readFileSync,writeFileSync} from 'node:fs';
import {get,file} from './io.mjs';
const payload=readFileSync(file('input.gz')).toString('base64'),manifest=get('manifest.json');
const cells=[];
function add(text,type='code'){
 const cell={cell_type:type,metadata:{id:'step'+cells.length},source:text.match(/[^\n]*\n|[^\n]+$/g)};
 cells.push(type==='code'?{...cell,outputs:[],execution_count:null}:cell);
}
add('# Tickspire · XAUUSD confirmation study\nReview five-minute reversals, then score one-minute breaks and structural target outcomes separately. Training inputs contain numeric observations grouped by anonymous year. No order routing or account access. The two evaluation years stay local.','markdown');
add('import torch\nassert torch.cuda.is_available(), "Select a GPU runtime first"\nprint(torch.cuda.get_device_name())');
add(readFileSync(new URL('fit.py',import.meta.url),'utf8').split("if __name__")[0]);
for(const [i,block] of payload.match(/.{1,125000}/g).entries()){
  add('payload '+(i?'+=':'=')+' (\n'+block.match(/.{1,5000}/g).map(b=>'"'+b+'"').join('\n')+'\n)');
}
add(`raw=base64.b64decode(payload)
assert hashlib.sha256(gzip.decompress(raw)).hexdigest()=="${manifest.digest}"
result=fit(raw,'cuda')
dest=Path('tickspire-confirmation-${manifest.digest.slice(0,10)}.json')
dest.write_text(json.dumps(result,allow_nan=False,separators=(',',':')))
check=hashlib.sha256(dest.read_bytes()).hexdigest()
print("Finished",result['device'],check)`);
add('print("CONFIRMATION_EXPORT",check+"."+base64.b64encode(gzip.compress(dest.read_bytes())).decode())');
const out=file('Tickspire-confirmation-'+manifest.digest.slice(0,10)+'.ipynb');
writeFileSync(out,JSON.stringify({nbformat:4,nbformat_minor:0,metadata:{accelerator:'GPU',colab:{gpuType:'L4'},kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells}));
console.log(out.href,cells.length);

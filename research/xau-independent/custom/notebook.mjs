import {readFileSync,writeFileSync} from 'node:fs';
import {read as load,hash,path as local} from './source.mjs';
import {gunzipSync} from 'node:zlib';

const model=load('cpu.json');
const cells=[];
function cell(type,src){
  cells.push({cell_type:type,metadata:{id:'review-'+cells.length},source:src.split(/(?<=\n)/),
    ...(type==='code'?{outputs:[],execution_count:null}:{})});
}
cell('markdown','# Tickspire · XAUUSD custom bands 2\nTrain conditional source, shape family and neighbouring edge rankings. Each fit uses only anonymous chart features and numeric choices. No notes, account data, price tape or trading access. GPU only.');
cell('code','import torch, base64\nassert torch.cuda.is_available(), "Choose an available GPU before continuing"\nprint(torch.cuda.get_device_name())\n');
for(const name of ['fit.py'])cell('code',readFileSync(new URL(name,import.meta.url),'utf8').split('if __name__')[0]);
for(const [name,variable] of [['input.gz','primary']]){
  const bytes=readFileSync(local(name));
  cell('code',variable+'=base64.b64decode("'+bytes.toString('base64')+'")\nassert hashlib.sha256(gzip.decompress('+variable+')).hexdigest()=="'+hash(gunzipSync(bytes))+'"\n');
}
const suffix=model.digest.slice(0,10);
cell('code',`a = fit(primary,"cuda")
a["device"] = torch.cuda.get_device_name()
out = Path("tickspire-custom-${suffix}.json")
out.write_text(json.dumps(a,allow_nan=False,separators=(",",":")))
digest = hashlib.sha256(out.read_bytes()).hexdigest()
print("Export ready",a["device"],len(a["folds"]),"splits",out.name,digest)
`);
cell('code','print(digest+"."+base64.b64encode(gzip.compress(out.read_bytes())).decode())\n');
const path=local('Tickspire-custom-'+suffix+'.ipynb');
writeFileSync(path,JSON.stringify({nbformat:4,nbformat_minor:0,metadata:{accelerator:'GPU',colab:{gpuType:'L4'},
  kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells}));
console.log(path);

import {readFileSync,writeFileSync} from 'node:fs';
import {load,hash,local} from './snapshot.mjs';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
const model=load('cpu.json');
const cells=[];
function cell(type,src){
  cells.push({cell_type:type,metadata:{id:'review-'+cells.length},source:src.split(/(?<=\n)/),
    ...(type==='code'?{outputs:[],execution_count:null}:{})});
}
cell('markdown','# Tickspire · XAUUSD boundary review 1\nTrain a compact source, boundary and intent model plus two comparison rankers. Each fit uses only anonymous chart features and numeric choices. No notes, account data, price tape or trading access. GPU only.');
cell('code','import torch, base64\nassert torch.cuda.is_available(), "Choose an available GPU before continuing"\nprint(torch.cuda.get_device_name())\n');
for(const name of ['fit.py','fit_alternatives.py'])cell('code',readFileSync(new URL(name,import.meta.url),'utf8').split('if __name__')[0]);
for(const [name,variable] of [['input.gz','primary'],['comparisons.gz','secondary']]){
  const bytes=readFileSync(local(name));
  cell('code',variable+'=base64.b64decode("'+bytes.toString('base64')+'")\nassert hashlib.sha256(gzip.decompress('+variable+')).hexdigest()=="'+hash(gunzipSync(bytes))+'"\n');
}
const suffix=model.digest.slice(0,10);
cell('code',`from google.colab import files
a = fit(primary,"cuda")
b = alternatives(secondary,"cuda")
out = Path("tickspire-review-${suffix}.json")
out.write_text(json.dumps({"primary":a,"secondary":b},allow_nan=False))
print(a["device"],len(a["folds"]),"fits per group",out.name,hashlib.sha256(out.read_bytes()).hexdigest())
files.download(str(out))
`);
const path=local('Tickspire-review-'+suffix+'.ipynb');
writeFileSync(path,JSON.stringify({nbformat:4,nbformat_minor:0,metadata:{accelerator:'GPU',colab:{gpuType:'L4'},
  kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells}));
console.log(fileURLToPath(path));

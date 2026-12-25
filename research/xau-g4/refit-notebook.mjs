import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const file=f=>new URL(f,import.meta.url);
const read=f=>readFileSync(file(f));
const sha=x=>createHash('sha256').update(x).digest('hex');
const data=read('tickspire-entry-data.json'), style=read('style-data.json');
const code=s=>({cell_type:'code',metadata:{},execution_count:null,outputs:[],source:s.match(/[^\n]*\n|[^\n]+$/g)});
const payload=(name,raw)=>code('import base64, gzip\n'+name+'=gzip.decompress(base64.b64decode(\n'+gzipSync(raw).toString('base64').match(/.{1,1200}/g).map(x=>"    '"+x+"'").join('\n')+'\n))\nassert hashlib.sha256('+name+").hexdigest()=='"+sha(raw)+"'\n");
const cells=[{cell_type:'markdown',metadata:{},source:['# Tickspire · XAUUSD setup selection and entry calibration\n','Independent M5 source preference and M1 outcome models. Only numerical training data is included. Historical simulation only.']},
  code(read('entry-refit.py').toString()+'\n'+read('style-refit.py').toString()),
  payload('entry_data',data),payload('style_data',style),
  code(`from google.colab import files
entry_path = fit_entry(entry_data)
candidate = dict(calibration=json.loads(entry_path.read_bytes()),style=fit_style(json.loads(style_data)),styleDigest=hashlib.sha256(style_data).hexdigest())
path=Path('tickspire-refit-${sha(data).slice(0,12)}.json')
path.write_text(json.dumps(candidate,allow_nan=False,separators=(',',':')))
print('Export',path.name,hashlib.sha256(path.read_bytes()).hexdigest())
files.download(str(path))
`)];
const nb={nbformat:4,nbformat_minor:0,metadata:{accelerator:'GPU',colab:{gpuType:'L4'},kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells};
const name='Tickspire-Refit-'+sha(data).slice(0,12)+'.ipynb';
writeFileSync(file(name),JSON.stringify(nb));
console.log(name,sha(data),sha(style));

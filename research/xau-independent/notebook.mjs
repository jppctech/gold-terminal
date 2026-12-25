import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const file=name=>new URL(name,import.meta.url);
const cells=[];
function cell(type,source){
  cells.push({cell_type:type,metadata:{id:'independent-'+cells.length},
    source:source.split(/(?<=\n)/),...(type==='code'?{outputs:[],execution_count:null}:{})});
}
const gz=readFileSync(file('private/fit.gz'));
const {digest}=JSON.parse(readFileSync(file('manifest.json')));
if(createHash('sha256').update(gunzipSync(gz)).digest('hex')!==digest) throw Error('Input mismatch');
cell('markdown','# Tickspire  ·  Independent zone selection\nXAUUSD paper research. Choose L4 or another GPU before running all cells. Fits on anonymous features with grouped journal exclusions. No market connection or Drive mount. The final cell downloads numeric weights.');
cell('code',`import base64, torch
assert torch.cuda.is_available(), "Select a GPU runtime first"
print(torch.cuda.get_device_name())
chunks=[]
`);
cell('code',readFileSync(file('fit.py'),'utf8').split('if __name__')[0]);
for(const chunk of gz.toString('base64').match(/.{1,100000}/g))
  cell('code','chunks.append("'+chunk+'")\n');
cell('code',`from google.colab import files
raw=base64.b64decode(''.join(chunks))
assert hashlib.sha256(gzip.decompress(raw)).hexdigest()=="${digest}"
path=Path("tickspire-independent-${digest.slice(0,10)}.json")
export(raw,"cuda",path)
files.download(str(path))
`);
writeFileSync(file('private/Tickspire-independent-'+digest.slice(0,10)+'.ipynb'),JSON.stringify({nbformat:4,nbformat_minor:0,
 metadata:{accelerator:'GPU',colab:{gpuType:'L4'},kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells}));

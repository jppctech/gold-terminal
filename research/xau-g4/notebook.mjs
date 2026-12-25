import {readFileSync,writeFileSync} from 'node:fs';
const load=f=>readFileSync(new URL(f,import.meta.url));
const {digest}=JSON.parse(load('manifest.json'));
const parts=load('observations.json.gz').toString('base64').match(/.{1,350000}/g);
const code=(text,form=false)=>({cell_type:'code',metadata:form?{cellView:'form'}:{},execution_count:null,outputs:[],source:text.match(/[^\n]*\n|[^\n]+$/g)});
const md=text=>({cell_type:'markdown',metadata:{},source:[text]});
const version='Tickspire-XAU-GPU-'+digest.slice(0,10);
const notebook={nbformat:4,nbformat_minor:0,metadata:{
  accelerator:'GPU',colab:{name:version,gpuType:'L4'},kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells:[
  md('# Tickspire · XAUUSD · GPU training\n\nUse a CUDA GPU. The export records the assigned device. Only numerical examples and labels are included. The exported candidate is evaluated locally in simulation. No broker connection, Drive mount or credentials.'),
  code(load('train.py').toString()+'\nverify()\nchunks=[]\n'),
  ...parts.map((part,i)=>code('#@title Numerical observations '+(i+1)+' / '+parts.length+'\nchunks.append(\n'+part.match(/.{1,1600}/g).map(x=>"  '"+x+"'").join('\n')+'\n)\n',true)),
  md('### Fit, validate and export\nHistorical model selection uses June and July 2026. Reviewed examples personalize the frozen selections. Stop regression uses the available drawings. Retrospective scores do not authorize promotion.'),
  code("from google.colab import files\nartifact=run(base64.b64decode(''.join(chunks)),'"+digest+"')\nfiles.download(str(artifact))\n")
]};
writeFileSync(new URL(version+'.ipynb',import.meta.url),JSON.stringify(notebook));
console.log(version);

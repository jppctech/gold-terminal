import { readFileSync,writeFileSync } from 'node:fs';
const file = f => new URL(f,import.meta.url);
const lines = text=>text.match(/[^\n]*\n|[^\n]+$/g);
const code = (text,metadata={})=>({cell_type:'code',metadata,execution_count:null,outputs:[],source:lines(text)});
const md = text=>({cell_type:'markdown',metadata:{},source:lines(text)});
const payload=readFileSync(file('features.json.gz')).toString('base64').match(/.{1,1024}/g);
const digest=JSON.parse(readFileSync(file('training-set.json'))).digest;
const notebook={nbformat:4,nbformat_minor:0,metadata:{
  accelerator:'GPU',colab:{name:'XAU zone coach · reviewed examples',gpuType:'L4'},
  kernelspec:{name:'python3',display_name:'Python 3',language:'python'}},cells:[
  md('# XAUUSD · Zone and entry review\nRun all cells to train two small local scoring models. No broker, live account, API key or Drive mount is used. Only numerical inputs and labels are embedded. The output downloads as xau-coach-reviewed.json.\n\nThe historical checkpoint fits through May 2026. June and July select the checkpoint. The separate coached copy incorporates reviewed chart examples and October corrections. August and September are held locally for replay. Scores rank paper setups and cannot guarantee a win.'),
  code('#@title Load the measured examples and verify their fingerprint\nimport base64, hashlib, google.colab\nbundle_bytes=base64.b64decode(\n'+payload.map(v=>"    '"+v+"'").join('\n')+"\n)\nassert hashlib.sha256(bundle_bytes).hexdigest() == '"+digest+"'\nprint('Verified',len(bundle_bytes),'compressed bytes')\n",{cellView:'form'}),
  md('### Train and export\nThe 5m head ranks directional reactions. The 1m head studies completed simulated fills. A skipped trade never receives a made-up profit. The later journal observations are added only after freezing the historical model.\n\nRevision 2 corrects the timing of a negative example. A candle that misses demand is a negative. A later test that reaches demand on a separate clock is left unlabelled. The position rules and the historical training and validation examples are unchanged.'),
  code(readFileSync(file('train.py'),'utf8'))
]};
writeFileSync(file('XAU-zone-coach-reviewed.ipynb'),JSON.stringify(notebook));

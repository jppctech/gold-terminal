import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {file,get,digest} from './io.mjs';
const added=get('adapt.json').inputs.filter(r=>['43','44'].includes(r.id));
assert.equal(added.length,2);
const output=[];
for(const {input:[candles,opts],label} of added){
  assert(opts.length===4&&label>=0);
  for(let i=0;i<4;i++){
    const rotated=opts.slice(i).concat(opts.slice(0,i));
    output.push([[candles,rotated],rotated.indexOf(opts[label])]);
  }
}
const data=gzipSync(JSON.stringify(output));
writeFileSync(file('two.gz'),data);
console.log(output.length,digest(data));

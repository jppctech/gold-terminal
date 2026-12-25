import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {file} from './io.mjs';
import {fileURLToPath} from 'node:url';
const html=readFileSync(new URL('../../xau-trade-journal/43-44-review.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
const buttons=[],els={wide:{},micro:{},detail:{},steps:{append:b=>buttons.push(b)}};
const document={getElementById:k=>els[k],querySelectorAll:()=>buttons,createElement:()=>({setAttribute(k,v){this[k]=v}})};
new Function('document',script)(document);
assert.equal(buttons.length,5);
for(const [i,b] of buttons.entries()){
  b.onclick();
  assert.equal(buttons.filter(b=>b['aria-pressed']).length,1);
  assert.equal(b['aria-pressed'],true);
  const tag=['3642.55','3643.29','3643.48','3646.59','3647.15'][i];
  assert(els.micro.innerHTML.includes(tag));
  assert.equal(els.micro.innerHTML.includes('14:18  O'),i>=1);
  assert(!els.micro.innerHTML.includes('NaN'));
  await sharp(Buffer.from(els.micro.innerHTML)).png().toFile(fileURLToPath(file('close-'+i+'.png')));
}
assert(!els.wide.innerHTML.includes('NaN'));
await sharp(Buffer.from(els.wide.innerHTML)).png().toFile(fileURLToPath(file('wide.png')));
console.log('Verified five replay cutoffs and overview');

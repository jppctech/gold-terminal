import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {file} from './io.mjs';
import {fileURLToPath} from 'node:url';

test('Review filters, candle cutoffs and the three zone views work for all 30 charts',async()=>{
  const html=readFileSync(new URL('zone-comparison.html',import.meta.url),'utf8');
  const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(([,k])=>[k,{}]));
  ids.filter.value='miss';
  const buttons=['both','manual','bot'].map(mode=>({dataset:{mode},setAttribute(k,v){this[k]=v}}));
  const dom={getElementById:id=>ids[id],querySelectorAll:()=>buttons,addEventListener(){}};
  const script=html.split('<script>')[1].split('</script>')[0];
  const rows=new Function('document',script+';return cases;')(dom);
  assert.equal(rows.length,30);
  assert.equal(new Set(rows.map(r=>r.id)).size,30);
  assert.equal(ids.case.value,'Z060');
  ids.next.onclick();
  assert.equal(ids.case.value,'Z117');
  ids.prev.onclick();
  assert.equal(ids.case.value,'Z060');
  for(const [key,n] of Object.entries({miss:18,early:12,rank:6,hit:12,custom:5,all:30})){
    ids.filter.value=key;
    ids.filter.onchange();
    assert.equal(ids.counter.textContent,'1 / '+n);
    assert.equal(ids.case.innerHTML.split('<option').length,n+1);
  }
  for(const r of rows){
    assert.equal(r.bars.at(-1)[5],r.date.slice(11));
    assert(r.bars.every((v,i)=>!i||v[0]>r.bars[i-1][0]));
    ids.case.onchange({target:{value:r.id}});
    assert(ids.title.textContent.includes(r.id));
    assert(ids.comment.textContent);
    for(const b of buttons){
      b.onclick();
      assert.equal(buttons.filter(b=>b['aria-pressed']).length,1);
      const svg=ids.panel.innerHTML;
      assert(!/NaN|undefined|Infinity/.test(svg));
      assert.equal(svg.includes('YOUR BASE'),b.dataset.mode!=='bot');
      assert.equal(svg.includes('BOT BASE'),b.dataset.mode!=='manual');
      assert.equal(svg.split('<title>').length,r.bars.length+1);
      if(b.dataset.mode==='both'){
        const labels=[...svg.matchAll(/<text x="([^"]+)" y="20"[^>]*>(?:YOUR|BOT) BASE/g)].map(m=>Number(m[1]));
        assert.equal(labels.length,2);
        assert(Math.abs(labels[0]-labels[1])>80,r.id);
      }
      const input=sharp(Buffer.from(svg));
      assert.equal((await input.metadata()).width,1260);
      if(b.dataset.mode==='both'&&['Z060','Z117','Z050'].includes(r.id)){
        await input.png().toFile(fileURLToPath(file(r.id+'-view.png')));
      }
    }
  }
});

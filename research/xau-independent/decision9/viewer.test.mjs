import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Manual and both model overlays align to observed candles in every review',()=>{
  const html=readFileSync(new URL('review.html',import.meta.url),'utf8');
  const ids=Object.fromEntries([...html.matchAll(/ id="([\w-]+)"/g)].map(([,k])=>[k,{dataset:{}}]));
  ids.sample.value='later';
  ids.filter.value='swaps';
  const buttons=['r9','r8','manual'].map(view=>({dataset:{view},setAttribute(k,v){this[k]=v}}));
  const doc={getElementById:id=>ids[id],querySelectorAll:()=>buttons,addEventListener(){}};
  const rows=new Function('document',html.split('<script>')[1].split('</script>')[0]+';return cases;')(doc);
  assert.equal(rows.length,153);
  for(const key of ['later','byMonth']){
    ids.sample.value=key;
    ids.sample.onchange();
    const set=rows.filter(r=>r.key===key);
    assert.equal(set.length,key==='later'?30:123);
    const options=[...ids.filter.innerHTML.matchAll(/value="([a-z]+)"/g)].map(m=>m[1]);
    assert.equal(options.includes('edges'),key==='byMonth');
    for(const value of options){
      ids.filter.value=value;
      ids.filter.onchange();
      assert.equal(ids.filter.value,value);
      assert(ids.case.innerHTML.includes('<option'));
      const first=ids.case.value;
      ids.next.onclick();ids.prev.onclick();
      assert.equal(ids.case.value,first);
    }
    ids.filter.value='all';
    ids.filter.onchange();
    for(const r of set){
      assert.equal(r.bars.at(-1)[5],r.date.slice(11));
      ids.case.onchange({target:{value:r.id}});
      for(const b of buttons){
        b.onclick();
        const v=b.dataset.view;
        assert(r[v].index>=0&&r[v].index<r.bars.length);
        assert.equal(r[v].clock.slice(11),r.bars[r[v].index][5]);
        assert.equal(b['aria-pressed'],'true');
        const svg=ids.panel.innerHTML;
        assert(!/undefined|NaN|Infinity/.test(svg));
        assert(svg.includes('YOUR BASE'));
        assert.equal(svg.includes('R8 BASE'),v==='r8');
        assert.equal(svg.includes('R9 BASE'),v==='r9');
        assert.equal(svg.split('<title>').length-1,r.bars.length);
        assert.equal(ids.status.dataset.kind,r.match);
      }
    }
  }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const path=new URL('review.html',import.meta.url);
test('Both samples, filters and alternative overlays render without future candles or invalid coordinates',{skip:!existsSync(path)},()=>{
  const html=readFileSync(path,'utf8');
  const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(([,k])=>[k,{querySelector(){return {}}}]));
  ids.context.value='later';ids.category.value='miss';
  const buttons=['both','manual','bot'].map(mode=>({dataset:{mode},setAttribute(k,v){this[k]=v}}));
  const doc={getElementById:id=>ids[id],querySelectorAll:()=>buttons,addEventListener(){}};
  const cases=new Function('document',html.split('<script>')[1].split('</script>')[0]+';return cases;')(doc);
  assert.equal(cases.length,153);
  for(const key of ['later','byMonth']){
    ids.context.value=key;ids.context.onchange();
    for(const kind of ['miss','early','hit','rank','custom','gain','lost','all']){
      ids.category.value=kind;ids.category.onchange();
      assert.equal(ids.category.value,kind);
      assert(ids.case.innerHTML.includes('<option'));
      const first=ids.case.value;ids.next.onclick();ids.prev.onclick();assert.equal(ids.case.value,first);
    }
    for(const r of cases.filter(v=>v.test===key)){
      assert.equal(r.bars.at(-1)[5],r.date.slice(11));
      ids.case.onchange({target:{value:r.id}});
      for(const k of ['combined','prior','independent','matching']){
        ids.model.value=k;ids.model.onchange();
        assert.equal(ids.model.value,r[k]?k:'combined');
        for(const b of buttons){
          b.onclick();
          const svg=ids.panel.innerHTML;
          assert(!/undefined|NaN|Infinity/.test(svg));
          assert.equal(svg.includes('YOUR BASE'),b.dataset.mode!=='bot');
          assert.equal(svg.includes('SELECTED'),b.dataset.mode!=='manual');
          assert.equal(svg.split('<title>').length-1,r.bars.length);
        }
      }
    }
  }
});

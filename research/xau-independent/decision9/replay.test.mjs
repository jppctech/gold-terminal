import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
test('Both chart scales, all 43 base quote trade records and Nov 12 guard shortcut',()=>{
  const html=readFileSync(new URL('replay.html',import.meta.url),'utf8');
  const ids=Object.fromEntries([...html.matchAll(/ id="([\w-]+)"/g)].map(([,k])=>[k,{style:{},setAttribute(p,v){this[p]=v}}]));
  const doc={getElementById:id=>ids[id]};
  ids.feed.value='ticks';ids.version.value='R9';
  const rows=new Function('document',html.split('<script>')[1].split('</script>')[0]+';return cards;')(doc);
  assert.equal(rows.length,43);
  for(const key of ['ticks','primary'])for(const model of ['R8','R9']){
    ids.feed.value=key;ids.version.value=model;ids.feed.onchange();
    const list=rows.filter(v=>v.key===key&&v.model===model);
    for(const t of list){
      assert(ids.heading.textContent.includes(t.start));
      for(const view of ['full','trigger']){
        ids[view].onclick();
        const svg=ids.panel.innerHTML;
        assert.equal(svg.split('<title>').length-1,(view==='full'?t.five:t.one).length);
        assert(!/undefined|NaN|Infinity/.test(svg+ids.outcome.textContent+ids.stats.innerHTML));
        assert(svg.includes('ENTRY'));
        if(view==='full')assert(svg.includes('SL ')&&svg.includes('TP '));
      }
      ids.next.onclick();
    }
    assert(ids.heading.textContent.includes(list[0].start));
  }
  ids.duplicate.onclick();assert(ids.comparison.textContent.includes('R9 blocked'));
  assert(ids.heading.textContent.includes('2026-11-12 06:16'));
});

// Headless rendering test for the locally generated chart module and its filters.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {get,file} from './io.mjs';
const html=readFileSync(file('zones.html'),'utf8');
const js=html.split('<script>')[1].split('</script>')[0];
const {byMonth}=get('review.json'),dom=new Map();
function element(){
  return {style:{},value:'0',children:[],set id(key){dom.set(key,this);},
    add(x){this.children.push(x);},append(...els){this.children.push(...els);},
    replaceChildren(...els){this.children=els;}};
}
function el(id){if(!dom.has(id))dom.set(id,element());return dom.get(id);}
const script={document:{getElementById:el,createElement:element},Option:class {constructor(name,value){this.name=name;this.value=value;}}};
runInNewContext(js,script,{timeout:3000});
const groups=[40,8,1,33,31,29,28,123];
let total=0;
for(const [i,n] of groups.entries()){
  el('filter').value=String(i);el('filter').onchange();
  assert.equal(el('case').children.length,n);
  if(i!==7)continue;
  for(const [idx,t] of byMonth.entries()){
    el('case').value=String(idx);
    el('case').onchange({target:el('case')});
    const svg=el('chart').innerHTML;
    assert(el('caseinfo').textContent.startsWith(t.id));
    assert(!/NaN|undefined|Infinity/.test(svg));
    assert(svg.includes('<svg ')&&svg.endsWith('</svg>'));
    assert.equal(svg.match(/<circle /g).length,1+Number(!!t.r4.draw)+Number(!!t.r6.draw));
    assert(svg.includes(t.target.low.toFixed(2))||el('compare').children[0].children[2].textContent.includes(t.target.low.toFixed(2)));
    const candles=svg.match(/<title>/g)?.length;
    assert(candles>2);
    total+=candles;
    for(let j=0;j<3;j++){
      const check=el('toggle'+j);if(check.disabled)continue;
      check.checked=false;check.onchange();assert.notEqual(el('chart').innerHTML,svg);
      check.checked=true;check.onchange();assert.equal(el('chart').innerHTML,svg);
    }
  }
  el('prev').onclick();assert.equal(el('case').value,'121');
  el('next').onclick();assert.equal(el('case').value,'122');
}
console.log('Checked 8 filters, 123 chart renderings,',total,'candles, navigation and all available band toggles.');

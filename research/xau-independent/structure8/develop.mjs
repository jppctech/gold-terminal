import {get,save} from './io.mjs';
import {get as r6} from '../competition/io.mjs';
import {compile,counts,assess} from './rank.mjs';

const rank=compile(get('cpu.json')),screens=get('screens.json');
const rows=r6('review.json').byMonth.filter(r=>r.month<'2026');
const score=list=>list.match+list.source*.35+list.custom*.5;
const results=[];
for(const src of [3,2,1,0])for(const edge of [3,2,1,0])
for(const [bonus,margin] of [[0,0],[.5,0],[1,.25],[2,.5],[4,1]])for(const anchor of bonus?[.25,1,3]:[0]){
  const policy={src,edge,bonus,anchor,margin};
  const list=rows.map(r=>{
    const res=rank(screens[r.id],bonus?r.r6.draw:null,'dev'+r.month,policy);
    return {custom:r.custom,...assess(res,r.target)};
  });
  const c=counts(list);results.push({policy,...c,score:score(c)});
}
results.sort((a,b)=>b.score-a.score);
const bare=results.find(r=>!r.policy.bonus),best=results.find(r=>r.policy.bonus);
const base=counts(rows.map(r=>({...r.r6,custom:r.custom})));
const selection={bare:bare.policy,combined:best.policy};
console.log({base,bare,best});
save('dev.json',results);save('policy.json',selection);

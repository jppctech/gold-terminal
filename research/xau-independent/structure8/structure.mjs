// A zone is formed with closed bars only. All features face the direction
// away from the zone, so a reflected chart has the same input vector.
import {sourceShape} from '../../../lib/xau-coach.mjs';
import {signFor} from '../../../lib/xau-zones.mjs';
import {rules} from '../../../lib/xau-zone-bot.mjs';

const med=a=>a.sort((x,y)=>x-y)[a.length>>1];
const span=b=>b.high-b.low;
const tip=(b,s)=>s===1?b.low:-b.high;
const top=(b,s)=>-tip(b,-s);
const body=(b,s)=>Math.min(s*b.open,s*b.close);
const ceil=(b,s)=>Math.max(s*b.open,s*b.close);
const round=x=>Math.round(x*100)/100;
const log=x=>Math.log1p(Math.max(0,x));
const clip=x=>Math.max(-4,Math.min(4,x));
const budget=rules.maxRisk/(rules.lot*rules.contract);
const values=x=>{
  if(!x.every(Number.isFinite))throw Error('Invalid structure feature');
  return x.map(v=>Math.round(clip(v)*1e5)/1e5);
};
export function sessionBreak(last,now){
  const elapsed=now-last;
  if(elapsed===300)return 'next';
  // Only a daily closure or Friday-to-Sunday/Monday gap can retain bases.
  const a=new Date(last*1000),b=new Date(now*1000);
  if(elapsed>=2700&&elapsed<=10800&&a.getUTCHours()>=19&&b.getUTCHours()>=20)return 'daily';
  if(a.getUTCDay()===5&&[0,1].includes(b.getUTCDay())&&elapsed>=36*3600&&elapsed<=76*3600)return 'weekend';
  return 'reset';
}
// No test bar is an input to these edge candidates.
export function form(h,j,side,depth=2){
  if(j<5||j+depth>=h.length)return null;
  const a=h[j],n=h[j+1],end=h[j+depth],s=signFor(side);
  if(h[j-2].time+300*(depth+2)!==end.time||!span(a))return null;
  const lo=b=>tip(b,s),hi=b=>top(b,s),p=lo(a),d=span(a);
  const left=h.slice(Math.max(0,j-18),j),right=h.slice(j+1,j+1+depth);
  const u=med([...left,a,...right.slice(0,2)].map(span));
  if(!(u>0))return null;
  const defended=depth===4;
  if(defended){
    const [b,c,o,q]=right,lid=Math.max(hi(a),hi(b),hi(c)),bottom=Math.min(p,lo(c));
    if(left.length<12||p>=lo(b)||lo(c)>=lo(b)||Math.abs(lo(c)-p)>.25*med(left.slice(-12).map(span))||
       s*o.close<=lid||s*q.close<=s*o.close||s*q.close-lid<med(left.slice(-12).map(span))||
       Math.min(lo(o),lo(q))<bottom)return null;
  }
  const w=body(a,s)-p,range=d/u,tail=w/d,step=s*(a.close-a.open)/d;
  const change=s*(n.close-n.open)/u,offset=(lo(n)-p)/u;
  const minLeft=Math.min(...left.slice(-2).map(lo));
  const minRight=Math.min(...right.map(lo));
  const floor=Math.min(p,minRight);
  const peak=Math.max(...right.map(b=>s*b.close));
  const follow=(peak-p)/u,prior=Math.max(...left.map(hi));
  const turn=p<=minLeft&&p<=minRight,paired=p<=minLeft&&offset<0&&change>0&&step<0;
  const impulse=step>.45&&d>.55*u;
  if(follow<.45||floor<p-1.6*u||(!turn&&!paired&&!impulse&&p>Math.min(minLeft,minRight)+.55*u))return null;
  const local=[...left.slice(-2),a,...right];
  const shelf=local.filter(b=>Math.abs(lo(b)-p)<.65*u);
  const edges=shelf.map(v=>body(v,s));
  const bands=[],used=new Set();
  function add(f,r,name){
    f=round(f);r=round(r);
    const width=r-f,key=f+'/'+r;
    if(used.has(key)||width<.009||width>Math.max(d*1.25,2.7*u)||r>hi(a)+1.5*u||f<p-1.6*u)return;
    used.add(key);
    const full=+(name==='Full'),wick=+(name==='Wick'),pair=+(name==='Pair'),multi=+(f<p-.005);
    const mid=+(name==='Mid'),shelved=+(name==='Shelf'),inner=+(name==='Body');
    const spread=width/u,loc=(r-p)/d,extension=(p-f)/u;
    const scaled=d/budget;
    const align=local.filter(b=>Math.abs(body(b,s)-r)<.13*u).length;
    const edgeDist=Math.abs(r-med(edges.slice()))/u;
    const x=values([full,wick,pair,multi,mid,shelved,inner,loc,loc*loc,spread,extension,
      log(spread),Math.abs(1-spread),width/budget,Math.max(0,width/budget-.6),
      align,edgeDist,Math.min(...right.map(b=>Math.abs(lo(b)-r)))/u,(peak-r)/u,
      ...[full,wick,pair,mid,multi].flatMap(kind=>[range,tail,step,scaled,change,offset,
        +turn,+paired,follow,+(step<0&&change>0),Math.abs(step),shelf.length-1].map(t=>t*kind))]);
    bands.push({low:s===1?f:-r,high:s===1?r:-f,variant:name,x});
  }
  if(defended){
    add(Math.min(p,lo(right[1])),med([hi(a),hi(n),hi(right[1])]),'Defended base');
    if(!bands.length)return null;
  }
  add(p,hi(a),'Full');add(p,body(a,s),'Wick');add(p,ceil(a,s),'Body');
  add(p,(hi(a)+p)/2,'Mid');add(p,med(edges.slice()),'Shelf');
  add(p,lo(n),'Next wick');add(p,body(n,s),'Next body');
  add(p,lo(left.at(-1)),'Prior wick');
  if(floor<p){
    add(floor,hi(a),'Pair');add(floor,body(a,s),'Pair wick');
    add(floor,p,'Undercut');add(floor,ceil(a,s),'Pair body');
  }
  if(shelf.length>1){
    const far=Math.min(...shelf.map(lo));
    add(far,med(shelf.map(hi)),'Cluster');
    add(far,med(edges.slice()),'Defended bodies');
    add(far,Math.max(...edges),'Body cluster');
    add(p,Math.max(...shelf.map(lo)),'Wick cluster');
    add(far,hi(a),'Outer');
  }
  // Compact pauses followed by expansion can span two candles.
  if(d<1.25*u && change>0)add(Math.min(p,lo(n)),hi(n),'Expansion');
  // Scale protective margins by local range, never by the return wick.
  for(const k of [.2,.5]){
    add(p-k*u,body(a,s),'Buffered tail');
    add(p-k*u,hi(a),'Buffered base');
    if(k===.2)add(p-k*u,ceil(n,s),'Buffered pair');
  }
  if(range>1.5){
    add(p,p+d/3,'Outer third');
    add(p,body(a,s)+.25*u,'Inner shelf');
    add(p,p+.6*d,'Impulse shelf');
  }
  if(!bands.length)return null;
  const prominence=left.filter(o=>lo(o)>=p).length/left.length;
  const launch=(peak-prior)/u,leg=(peak-Math.max(...left.slice(-4).map(hi)))/u;
  const formation=[range,tail,step,offset,change,Math.abs(step),follow,launch,leg,
    (minLeft-p)/u,(minRight-p)/u,prominence,+turn,+paired,+impulse,
    (lo(left.at(-1))-p)/u,(s*n.close-hi(a))/u,(s*n.close-s*a.open)/u,
    (hi(n)-hi(a))/u,shelf.length-1,+(step<0&&change>0),change*Math.max(-step,0),
    Math.min(1,prominence)*log(follow),+left.slice(-4).every(o=>lo(o)>p),
    +(peak>prior),+(peak>hi(a)),+(peak>hi(a)&&turn),+(minRight>p&&turn),
    (lo(h[j+2])-p)/u,lo(n)<p?change:0,(p-lo(left.at(-2)))/u];
  const zone={side,time:a.time,id:'r8-'+side+'-'+a.time,range:u,formed:end.time+300,
    size:d,wick:w,cluster:shelf.length,prominence,prior,origin:turn?'swing':'base',
    sourceShape:sourceShape(side,a,left),paired,defended,launch:follow,clearance:launch};
  return {p,u,zone,bands,formation};
}

export function createBook(){return {hist:[],active:[],parents:[],index:0,session:0}}
export function advance(book,b){
  const h=book.hist;
  // Read-only parent context can outlive the tradable band after a break.
  // The selector cannot turn a failed band back into an order.
  book.parents=book.parents.filter(v=>book.index+1-v.index<=432);
  if(h.length){
    if(b.time<=h.at(-1).time)throw Error('Non-chronological bar');
    const transition=sessionBreak(h.at(-1).time,b.time);
    if(transition==='reset'){h.length=0;book.active=[]}
    if(transition!=='next'){
      book.session++;
      book.active=book.active.filter(v=>!v.broken&&v.departed&&v.age<432);
      book.parents=[];
      for(const v of book.active){
        if(!v.zone.defended||v.session!==book.session-1)continue;
        const edge=v.bands.find(o=>o.variant==='Defended base');
        if(!edge||v.deep<tip(edge,signFor(v.zone.side))&&v.undercuts>0)continue;
        const {low,high}=edge;
        book.parents.push({side:v.zone.side,time:v.zone.time,low,high,formed:v.zone.formed,
          index:book.index-v.age,returnStart:b.time});
      }
    }
  }
  h.push(b);
  if(h.length>433)h.shift();
  book.index++;
  const hits=[],keep=[];
  for(const a of book.active){
    const {p,u,zone:z}=a,s=signFor(z.side),low=tip(b,s),high=top(b,s),c=b.close*s;
    a.age++;
    if(a.age>432||book.session-a.session>3)continue;
    const near=p+z.size;
    // Snapshot the earlier path before observing this reaction.
    if(a.departed&&span(b)>0&&low<=a.max&&high>=a.min&&low>=a.min-3*u&&
      (c>=a.min||body(b,s)>low)){
      const options=a.bands.filter(v=>b.low<=v.high&&b.high>=v.low&&a.peak>top(v,s)&&
        (c>=tip(v,s)||body(b,s)>low));
      if(options.length){
        const q=(low-p)/u,leg=(a.peak-p)/u,dist=(a.away-p)/u;
        const x=values(a.formation.concat([q,Math.abs(q),Math.abs(low-near)/u,
          Math.abs(low-p)/z.size,+(q<0),+(q>=0&&low<=near),leg,log(leg),dist,log(dist),
          log(a.age),log(a.since),log(a.visits),log(a.undercuts),+!a.visits,+!a.undercuts,
          a.clear/a.age,(a.deep-p)/u,a.broken,(c-p)/u,(b.open*s-p)/u,
          (c-low)/span(b),(body(b,s)-low)/span(b),leg/Math.sqrt(a.age),
          (a.peak-z.prior)/u,(a.peak-p)/Math.max(z.size,u),a.since/a.age,
          a.clear>0?Math.min(1,a.since/a.clear):0,
          Math.abs(q)/Math.max(1,leg),Math.abs(q)/Math.max(1,z.size/u),
          log(a.peaks),a.nearExit,+(a.session!==book.session)]));
        const origin={...z,peak:a.peak,away:a.away,tests:1+a.visits,
          departure:Math.max(0,dist),broken:a.broken,carried:a.session!==book.session};
        hits.push({origin,x,bands:options,first:a.since>0,deep:Math.min(low,a.recent),low,bar:b});
      }
    }
    a.peak=Math.max(a.peak,high);a.away=Math.max(a.away,c);
    if(c>near+.3*u&&low>p){a.departed=true;if(!a.nearExit)a.nearExit=1/a.age}
    if(low>near)a.clear++;
    if(low<p)a.undercuts++;
    if(a.departed&&low<=near){
      if(a.since>0)a.visits++;
      a.since=0;a.recent=Math.min(a.recent,low);
    }else if(low>near){a.since++;a.recent=Infinity}
    if(high===a.peak)a.peaks++;
    a.deep=Math.min(a.deep,low);
    a.broken=c<a.min?a.broken+1:0;
    // Every edge has its own invalidation price, even on nested bases.
    const held=Math.max(c,a.prev,a.prev2);
    if(held<a.max)a.bands=a.bands.filter(v=>held>=tip(v,s));
    a.prev2=a.prev;a.prev=c;
    if(a.broken<3&&a.bands.length)keep.push(a);
  }
  book.active=keep;
  for(const side of ['long','short']){
    for(const depth of [2,4]){
    const formed=form(h,h.length-1-depth,side,depth);
    if(!formed)continue;
    const {zone:z,p,u,bands}=formed,s=signFor(side);
    const recent=h.slice(-depth),lo=recent.map(v=>tip(v,s)),deep=Math.min(...lo);
    const away=Math.max(...recent.map(v=>s*v.close)),peak=Math.max(...recent.map(v=>top(v,s)));
    const departed=away>=p+z.size+.3*u;
    if(depth===4){
      // The second close above a defended cluster confirms new information.
      book.active=book.active.filter(x=>x.zone.id!==z.id);
    }
    book.active.push({...formed,session:book.session,age:depth,prev:s*b.close,prev2:s*h.at(-2).close,min:Math.min(...bands.map(v=>tip(v,s))),
      max:Math.max(...bands.map(v=>top(v,s))),away,peak,departed,nearExit:departed?.5:0,
      deep,clear:0,recent:Infinity,since:+departed,visits:0,undercuts:0,broken:0,peaks:0});
    }
  }
  return hits;
}
export function asTest(hit,band){
  const {origin,bar,low,deep,first}=hit;
  const s=signFor(origin.side);
  const {x,...bounds}=band;
  const zone={...origin,...bounds};
  return {bar,zone,first,tip:low,extreme:s*deep,swept:deep<tip(zone,s),
    reversal:origin.broken>0,outside:s*bar.close<tip(zone,s),reclaimed:s*bar.close>=top(zone,s)};
}

import {destinationRows} from '../../../lib/xau-structure.mjs';
import {protectedShelf} from '../../../lib/xau-independent.mjs';
import {signFor} from '../../../lib/xau-zones.mjs';
import {obstacle} from './obstacle.mjs';

// Both strength and rank are functions of market structure at the M5
// close. Neither the minimum reward rule nor any execution input is here.
export function classify(rows,base,fit){
  const profiles=rows.filter(o=>o.x[14]===1).map(r=>{
    const x=r.x;
    const [,,age,height,,right,rank,after,clear,,quick,,,repeat,,inside,peak]=x;
    const hold=fit.obstacle(obstacle(x));
    const distance=Math.expm1(x[0]);
    const twoSided=Math.expm1(height);
    const launch=Math.expm1(quick);
    const cluster=repeat>0&&rank>.85;
    // Balanced logit is a weak tie breaker. Repeated levels alone
    // must also show a real departure or sustained two-sided swing.
    const strong=clear&&(twoSided>=4||(twoSided>=3&&launch>=2&&rank>.88)||
      (cluster&&twoSided>=2.5&&launch>=1.5&&hold>=0));
    // A low left shoulder can still launch a large leg. Preserve that
    // origin even when its pre-turn prominence alone would be small.
    const origin=!!(clear&&!inside&&Math.expm1(right)>=4&&twoSided>=1.5&&after>=.95);
    const important=!!(strong||origin||clear&&peak&&twoSided>=2.2&&rank>.80);
    const strength=base.target(x)+.35*Math.tanh(hold)+.30*height+.15*quick+
      .18*Number(cluster)+.25*Number(important)-.15*Math.max(0,age-4);
    const why=!clear?'Prior close through the tip':strong?'Defended swing':origin?'Earlier launch':
      important?'Intervening leg extreme':inside?'Internal reaction':'Smaller prior pivot';
    return {time:r.time,price:r.price,clear:!!clear,major:important,strong:!!strong,
      hold,strength,why,distance,origin,peak:!!peak,twoSided,launch};
  });
  return profiles.sort((a,b)=>a.distance-b.distance);
}
export function selectTarget(rows,side,shelf,base,fit){
  const s=signFor(side);
  const bands=classify(rows,base,fit);
  const active=bands.filter(r=>r.clear);
  const major=active.filter(o=>o.major);
  // Prefer the highest supported pivot among established swings. A
  // closer dominant swing and a protected shelf remain hard caps.
  const peak=active.find(r=>r.peak);
  // An isolated historical extreme should not suppress every recent
  // reaction. A very distant swing needs evidence in the intervening leg.
  const local=peak?major.filter(r=>r.distance<=Math.max(2*peak.distance,peak.distance+4)||
    (r.strong&&r.twoSided>=6)):major;
  const candidates=local.length?local:active;
  let chosen=candidates.reduce((b,x)=>!b||x.strength>b.strength?x:b,null);
  const cap=active.find(t=>t.strong&&t.twoSided>=4&&(t.launch>=2||t.hold>=0));
  if(cap&&chosen&&s*(cap.price-chosen.price)<0)chosen=cap;
  // Nearby tips are a single obstacle. Prefer the edge of the
  // intervening leg if it is part of that same cluster, short of a cap.
  if(peak&&chosen&&Math.abs(peak.distance-chosen.distance)<.30&&
     (!cap||peak.distance<=cap.distance)){
    chosen={...peak,major:chosen.major||peak.major,why:'Intervening swing cluster'};
  }
  if(shelf&&(!chosen||s*(shelf.price-chosen.price)<=0)){
    chosen={...shelf,why:'Protected shelf',major:true,strong:true,hold:null};
  }
  if(!chosen)return null;
  const closer=bands.filter(b=>s*(b.price-chosen.price)<0);
  const brief=({time,price,major,why,hold})=>({time,price,major,why,hold});
  return {...brief(chosen),protected:!!chosen.protected,minor:closer.filter(b=>!b.major).map(brief),
    opposition:closer.filter(b=>b.major).map(brief)};
}
export function target(hist,z,base,fit){
  return selectTarget(destinationRows(hist,z),z.side,protectedShelf(hist,z.side),base,fit);
}

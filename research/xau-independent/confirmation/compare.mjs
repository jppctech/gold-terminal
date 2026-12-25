// Pair by actual quote time and side first. A different time counts as
// a new order even when it uses the same M5 return.
import assert from 'node:assert/strict';
export const stamp=t=>new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' ');
const fmt=n=>Number(n).toFixed(2);
const pct=n=>fmt(100*n);
export function compare(t,trace,ledger){
  const {entryTime:time,anchorTime:a,side,source}=t;
  const at=trace.status[time];
  assert(at&&trace.lock);
  const same=o=>o.anchorTime===a&&o.side===side&&o.source===source;
  const events=trace.events.filter(e=>e.anchor===a&&e.side===side&&e.source===source);
  const veto=events.find(o=>o.type==='M5'&&o.denied);
  const wait=events.find(o=>o.type==='entry'&&o.time===time&&o.denied==='M1');
  const exact=ledger.find(o=>o.entryTime===time&&o.side===side);
  const repeat=ledger.find(same);
  const match=exact??repeat;
  const result=match&&(match.r==null?'unresolved':fmt(match.r)+'R');
  let status,detail;
  if(match){
    status=exact?'Same fill':'Different time';
    if(exact)assert.equal(exact.entry,t.entry);
    detail=(wait?'The first break needed more evidence. ':'')+stamp(match.entryTime)+' IST, '+result+'.'+
      (exact&&!same(exact)?' The source or return changed.':'');
  }else if(veto){
    status='M5 veto';
    detail='M5 response scored '+pct(veto.read.score)+' against a cutoff of '+pct(veto.read.cut)+'.';
  }else if(wait){
    status='M1 wait';
    const weak=wait.breakout.weakM5?'M5 scored '+pct(wait.read.score)+' against '+pct(wait.read.cut):
      'M1 scored '+pct(wait.breakout.score)+' against '+pct(wait.breakout.cut);
    const v=wait.values;
    const missing=[v.netBreak<=0&&'break above spread',!v.cleanSince&&'hold of the far edge',
      !v.clearsBand&&'near-edge clearance',v.sustain<=0&&'progress beyond the M5 close'].filter(Boolean);
    detail=weak+'. Missing evidence included '+missing.join(' and ')+'. No replacement fill at this return.';
  }else if(at.prior==='Open trade'||at.prior==='Daily limit'){
    status=at.prior;
    detail='The original setup was unavailable on the revised path.';
  }else if(at.held){
    status='Side blocked';
    detail='An earlier '+side+' veto from '+stamp(at.held.since)+' IST still blocked this side. Its source was '+stamp(at.held.source)+'. The current return received no new vote.';
  }else if(at.waitingFor===a&&at.reset){
    status='Reference reset';
    detail='A close through the far edge at '+stamp(at.reset)+' IST erased the reference. The break needed another completed minute.';
  }else{
    status='Different sequence';
    detail=at.prior+'. '+(at.selected&&at.selected!==source?'The scanner selected another source at '+stamp(at.selected)+' IST.':'The prior signal was unavailable in the revised replay.');
  }
  return {exact:!!exact,repeat:!!repeat,replacementR:match?.r??null,status,disposition:status+'. '+detail};
}

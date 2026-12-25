// Only information available by the corresponding close or quote belongs here.
// Orient both directions toward the target, with local M5 range as the unit.
const clip = n => Math.max(-8, Math.min(8, n));
const median = a => a.sort((a,b) => a-b)[a.length >> 1];
const span = b => b.high - b.low;
const activity = (bar, history) => {
  const typical = median(history.map(b => b.tick_volume).filter(v => v > 0));
  return typical && bar.tick_volume > 0 ? Math.log(bar.tick_volume / typical) : 0;
};
export const zoneKeys = ['side','width','age','depth','outside','recovery','wick','body','range',
  'activity','priorMove','efficiency','relativeClose','approach','sourceRange','sourceActivity',
  'sourceBody','sourceWick','timeSin','timeCos',
  ...Array.from({length:5}, (_,i) => ['body','range','close'].map(k => k + (i+1))).flat()];
export const entryKeys = ['zoneRecovery','zoneWick','zoneWidth','age','break','body','closeLocation',
  'lag','risk','reward','spread','room','swept','session','repeat','reversal','activity','priorMove','efficiency'];

export function zoneVector(z, bar, history) {
  const prev = history.filter(b => b.time < bar.time).slice(-19);
  const s = z.side === 'long' ? 1 : -1;
  const tip = b => s === 1 ? b.low : b.high;
  const wick = b => Math.min(s*b.open, s*b.close) - s*tip(b);
  const near = s === 1 ? z.high : z.low;
  const far = s === 1 ? z.low : z.high;
  const unit = median(prev.map(span)) || span(bar) || 1;
  const range = span(bar) || 1;
  const leg = prev.slice(-6);
  const move = leg.length ? (leg.at(-1).close - leg[0].open)*s : 0;
  const path = leg.reduce((v,b) => v+span(b),0);
  const phase = 2*Math.PI*(bar.time+19800)/86400;
  const x = [s,(z.high-z.low)/unit,Math.log1p((bar.time-z.time)/300),
    s*(near-tip(bar))/unit, s*(far-tip(bar))/unit, s*(bar.close-tip(bar))/range, wick(bar)/range,
    s*(bar.close-bar.open)/range,span(bar)/unit,activity(bar,prev),move/unit,move/(path||1),
    s*(bar.close-near)/unit,s*(bar.open-near)/unit,...(z.sourceShape ?? [1,0,0,0]),
    Math.sin(phase),Math.cos(phase)];
  for (let i=1;i<=5;i++) {
    const b = prev.at(-i);
    x.push(...(b ? [s*(b.close-b.open)/unit,span(b)/unit,s*(b.close-near)/unit] : [0,0,0]));
  }
  return x.map(clip);
}

export function sourceShape(side, b, before) {
  const s = side === 'long' ? 1 : -1;
  const range = span(b) || 1;
  const tip = s === 1 ? b.low : b.high;
  return [span(b)/(median(before.map(span))||range),activity(b,before),s*(b.close-b.open)/range,
    (Math.min(s*b.open,s*b.close)-s*tip)/range].map(clip);
}

export function entryVector(p, quote, stop, rr) {
  const b = p.previous, s = p.side === 'long' ? 1 : -1;
  const range = span(b) || 1;
  const f = p.features;
  return [f.recovery,f.wick,p.chart[1],p.chart[2],s*(b.close-p.prior)/range,s*(b.close-b.open)/range,
    s*(b.close-(s===1?b.low:b.high))/range,Math.log(p.minute),stop,rr,(quote.ask-quote.bid)/stop,
    s*(quote.bid-(s===1?p.zone.low:p.zone.high))/stop,f.sweep,f.session,f.repeated,f.reversal,
    f.activity,p.chart[10],p.chart[11]].map(clip);
}

import { same } from './feedback.mjs';
const round=x=>Math.round(x*100)/100;
function candleStyle(zone,bar) {
  const [,open,high,low,close]=bar;
  if(zone.low===low&&zone.high===high)return 'Full candle';
  if(zone.side==='long'&&zone.low===low&&zone.high===Math.min(open,close))return 'Wick';
  if(zone.side==='short'&&zone.high===high&&zone.low===Math.max(open,close))return 'Wick';
  if(zone.low===Math.min(open,close)&&zone.high===Math.max(open,close))return 'Body';
  return 'Custom';
}
export function compareFeedback(c,row){
  const a=c.zone,z=row.zone;
  const bar=c.five.find(b=>b[0]===z.source);
  const [,o,h,l,close]=bar;
  const body=round(Math.abs(o-close));
  const wick=round(z.side==='long'?Math.min(o,close)-l:h-Math.max(o,close));
  const intersection=Math.max(0,Math.round((Math.min(a.high,z.high)-Math.max(a.low,z.low))*100));
  const union=Math.round((Math.max(a.high,z.high)-Math.min(a.low,z.low))*100);
  const sameSource=z.source===a.source&&z.side===a.side;
  return {case:c.name,key:c.key,kind:c.kind,category:c.category,test:c.anchor,method:c.method,original:a,
    zone:z,changed:!same(a,z),sameSource,overlapPct:round(intersection/union*100),
    matches90:sameSource&&10*intersection>=9*union,
    lowerDelta:round(z.low-a.low),upperDelta:round(z.high-a.high),
    selectedShape:candleStyle(z,bar),sourceCandle:bar,
    body,wick,wickToBodyPct:body?round(100*wick/body):null,
    ...(row.pair?{pair:row.pair,secondCandle:c.five.find(b=>b[0]===row.pair.time)}:{}),
    ...(row.reviewModel?{reviewModel:row.reviewModel,suggested:row.suggested,changedSuggestion:!same(row.suggested,z)}:{}),
    verdict:row.verdict,trade:row.trade,notes:row.notes,reviewedAt:row.savedAt,revision:row.revision};
}

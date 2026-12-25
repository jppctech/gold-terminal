// All graphics are plotted from the verified candle and quote data.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { ist } from './replay.mjs';

const ink = '#12263c', muted = '#475e74', gray = '#dce5ed', pale = '#f1f5f9';
const purple = '#783cb0', green = '#007355', red = '#b52b48', blue = '#1857b6', gold = '#a35a00';
const full = n => n.toFixed(2);
const signed = n => (n >= 0 ? '+' : '−') + full(Math.abs(n));
const hm = n => ist(n).slice(11, 16);
const date = n => ist(n).slice(8, 10) + ' Oct';
const fmt = n => date(n) + '  ' + hm(n);
const order = n => String(n).padStart(2, '0');
const rect = (x,y,w,h,c,r=0,alpha=1) => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" rx="'+r+'" opacity="'+alpha+'"/>';
const circle = (x,y,r,c,border='#fff',w=2) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" stroke="'+border+'" stroke-width="'+w+'"/>';
const line = (x,y,u,v,c=gray,w=1,dash='') => '<line x1="'+x+'" x2="'+u+'" y1="'+y+'" y2="'+v+'" stroke="'+c+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>';
const text = (x,y,str,size=19,c=ink,bold=false,align='start') =>
  '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+c+'" font-weight="'+(bold?700:400)+'" text-anchor="'+align+'">'+
  String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</text>';
const caption = (x,y,s,c=muted) => text(x,y,s,16,c,true);
const save = async (name,w,h,body) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" font-family="Arial, sans-serif">'+rect(0,0,w,h,'#fff')+body+'</svg>';
  await sharp(Buffer.from(svg)).png().toFile(fileURLToPath(new URL(name + '.png', import.meta.url)));
};
const checks = [
  ['Weak rejection', 'The 5m candle closed only 23% of its range below the high. It still had a large green body.', 'Weak 5m reaction'],
  ['Nearer demand', 'The 08:20 pivot confirmed at 08:35. Targeting 4171.90 offered just 1.67R.', 'Nearer target gave 1.67R'],
  ['Reclaim lost', 'The bid was back above 4188.11 when the short opened. The 1m break was only 0.01.', 'Bid lost the reclaim'],
  ['Local resistance', 'The bounce stalled below the 13:15 and 13:30 highs. Its best move was 0.89R.', 'Stalled near local highs'],
  ['Tokyo high held briefly', 'The revisit reached 4129.24, under 4129.39. The Tokyo high was still intact at entry.', 'No sweep at entry'],
  ['Weak second short', 'The bot sold again six minutes after a stop. It excluded nearby demand at 4127.24.', 'Weak repeat short'],
  ['Demand reclaimed', 'The low swept 4125.17 and recovered. Minute 11 confirmed the long. Bid crossed TP first.', 'Sweep and recovery'],
  ['Alternative target', 'The original 4127.24 target offered 1.55R. Using the earlier low gave 2.01R at two seconds and 1.90R at four.']
];

function candle(b,x,y,w) {
  const c = b.close >= b.open ? '#008779' : '#d34b58';
  return line(x,y(b.low),x,y(b.high),c,1.65)+rect(x-w/2,y(Math.max(b.open,b.close)),w,Math.max(1.8,Math.abs(y(b.open)-y(b.close))),c);
}

function detail({ tr:a, fives, minutes, number:n }) {
  const long = a.side === 'long', won = a.result === 'win', accent = won ? green : red;
  const alt = Boolean(a.originalTP);
  const title = (alt?'SKIPPED':order(n))+'    ·    '+fmt(a.entryTime)+'   ·   '+a.side.toUpperCase()+'    /    '+checks[n-1][0];
  let g = rect(0,0,1560,118,ink) + text(40,37,'XAUUSD     /     OCTOBER 2026     /     IST      •      PAPER REPLAY',17,'#bcd3e8',true)
    +text(40,87,title,32,'#fff',true)+text(1512,84,alt?'WHAT IF   /   NO TRADE':signed(a.r)+'R     '+signed(a.pnl)+' USD',28,alt?'#ffd381':won?'#78f1cb':'#ffb1ba',true,'end');
  g += caption(42,162,'5 MIN    /    '+hm(a.anchorTime)+'–'+hm(a.anchorTime+300)+' REACTION',purple)
    +caption(1020,162,'1 MIN    /    FRESH CANDLES FROM '+hm(a.anchorTime+300),blue)
    +line(986,140,986,610,gray,2);
  const left=40,right=824,top=202,bottom=534;
  const lo=Math.min(a.sl,a.tp,a.exit,...fives.map(b=>b.low)), hi=Math.max(a.sl,a.tp,a.exit,...fives.map(b=>b.high));
  const y=p=>top+(hi-p)*(bottom-top)/(hi-lo);
  const u = (right-left)/fives.length;
  const x=t=>left+u*(t-fives[0].time)/300;
  const ax=x(a.anchorTime)+u/2, ex=x(a.entryTime), ox=x(a.exitTime);
  const z=a.zone;
  for(let j=0;j<5;j++) g+=line(left,top+j*83,right,top+j*83);
  g+=rect(left,y(z.high),right-left,y(z.low)-y(z.high),purple,0,.16)
    +line(left,y(z.high),right,y(z.high),purple,1)+line(left,y(z.low),right,y(z.low),purple,1)
    +rect(ax-u/2,top-8,u,bottom-top+16,purple,0,.07);
  g+=rect(ex,Math.min(y(a.entry),y(a.tp)),ox-ex,Math.abs(y(a.entry)-y(a.tp)),green,0,.07)
    +rect(ex,Math.min(y(a.entry),y(a.sl)),ox-ex,Math.abs(y(a.entry)-y(a.sl)),red,0,.07);
  for (const b of fives) {
    const cx=x(b.time)+u/2;
    g+=candle(b,cx,y,Math.min(17,u*.55));
    if ((b.time+19800)%1200===0) g+=text(cx,571,hm(b.time),16,muted,false,'middle');
  }
  for(const [price,label,c] of [[a.sl,'SL',red],[a.entry,'IN',blue],[a.tp,'TP',green]]) {
    const v=y(price);
    g+=line(label==='IN'?ex:left,v,right,v,c,1.75,'7 4')+rect(right+3,v-16,139,32,c,4)
      +text(right+72,v+6,label+'   '+full(price),17,'#fff',true,'middle');
  }
  if(n===2) g+=line(x(a.anchorTime+300),y(4171.9),right,y(4171.9),gold,2.5,'3 4')+text(right-4,y(4171.9)-8,'Nearer demand   4171.90',16,gold,true,'end');
  if(alt) g+=line(left,y(a.originalTP),right,y(a.originalTP),gold,2,'3 4')
    +rect(right+3,y(a.originalTP)-16,139,32,gold,4)+text(right+72,y(a.originalTP)+6,'Bot   '+full(a.originalTP),17,'#fff',true,'middle');
  g+=circle(ax,y(long?a.reaction.low:a.reaction.high),9,'none',purple,3)
    +circle(ex,y(a.entry),7,blue)+circle(ox,y(a.exit),7,accent)
    +text(left,608,'Zone  '+full(z.low)+' – '+full(z.high)+'    ·    Source  '+fmt(z.time)+'    ·    Target source  '+fmt(a.targetTime),18,purple,true);
  const ml=1020, mr=1510, my0=207,my1=479;
  const mlo=Math.min(...minutes.map(b=>b.low)),mhi=Math.max(...minutes.map(b=>b.high));
  const my=p=>my0+(mhi-p)*(my1-my0)/(mhi-mlo),step=(mr-ml)/minutes.length;
  const mx=i=>ml+(i+.5)*step;
  for(let j=0;j<4;j++) g+=line(ml,my0+j*(my1-my0)/3,mr,my0+j*(my1-my0)/3);
  const last=minutes.length-1;
  g+=rect(mx(last)-Math.min(46,step*.46),my0-10,Math.min(92,step*.92),my1-my0+20,blue,5,.08);
  for (const [i,b] of minutes.entries()) {
    g+=candle(b,mx(i),my,Math.min(42,step*.49))
      +text(mx(i),517,i===0?'Ref':String(i+1),17,i===last?blue:muted,true,'middle');
  }
  g+=line(ml,my(a.prior),mr,my(a.prior),gold,2,'6 5')+circle(mx(last),my(a.signal.close),6,blue)
    +text(ml,550,'Previous '+(long?'high':'low')+'  '+full(a.prior),18,gold,true)
    +text(ml,580,'Minute '+a.minute+' closed at '+full(a.signal.close)+' at '+hm(a.confirmed),19,blue,true)
    +text(ml,608,'Break  '+full(Math.abs(a.prior-a.signal.close))+'    ·    Entry spread  '+full(a.spread),17,muted);
  g+=rect(40,636,1470,87,pale,8);
  const info=[alt?['BOT PLAN','1.55R']:['SCORE / 100',full(a.score)],['RISK',full(a.risk)+' USD'],[alt?'ALTERNATIVE':'PLAN',full(a.rr)+'R'],['BEST',signed(a.bestR)+'R'],
    ['EXIT  '+(long?'BID':'ASK'),full(a.exit)+'  at  '+ist(a.exitTime).slice(11,19)],['RESULT',won?'Target':'Stop']];
  let xx=65;
  for(const [i,[key,val]]of info.entries()){
    g+=caption(xx,666,key)+text(xx,701,val,23,i===5?accent:ink,true);
    xx+=[205,237,187,195,404,180][i];
  }
  g+=text(42,769,checks[n-1][1],22,ink,true)+text(42,807,'Purple marks the zone and reaction. Blue marks entry. The exit dot uses the first observed crossing. Candles show bid prices.',18,muted);
  return g;
}

function overview(plots,{ charts, controls }) {
  let g = rect(0,0,1510,148,ink)+text(44,43,'XAUUSD    /    13, 20 & 21 OCT 2026    /    IST     •     PAPER REPLAY',18,'#bcd3e8',true)
    +text(44,109,'Seven entries across three charts',41,'#fff',true)
    +text(1464,73,'1 target    /    6 stops',24,'#fff',true,'end')
    +text(1464,114,signed(charts.baseline.R)+'R     ·     '+signed(charts.baseline.USD)+' USD',29,'#ffb6bd',true,'end');
  const columns=[45,112,313,453,581,720,850,978,1132];
  const headers=['ID','ENTRY TIME','SIDE','SCORE','ENTRY','STOP','TARGET','RESULT','REVIEW'];
  headers.forEach((h,i)=>{g+=caption(columns[i],202,h);});
  g+=line(44,222,1466,222,gray,2);
  for(const {tr:a,number:n} of plots) {
    const y=265+(n-1)*69;
    const vals=[order(n),fmt(a.entryTime),a.side.toUpperCase(),full(a.score),full(a.entry),full(a.sl),full(a.tp),signed(a.r)+'R',checks[n-1][2]];
    if(n%2===0)g+=rect(39,y-43,1431,64,pale);
    const c=a.result==='win'?green:red;
    vals.forEach((s,j)=>{g+=text(columns[j],y,s,j===8?20:22,j===7?c:j===2?(a.side==='long'?green:red):j===0?muted:ink,j===2||j===7);});
  }
  g+=line(44,707,1466,707,gray,2)+caption(44,755,'WHAT CHANGED ON 14 OTHER OCTOBER DAYS',purple)
    +text(44,800,'Original bot    '+signed(controls.baseline.R)+'R',26,ink,true)+text(537,800,'Strong reactions only    '+signed(controls.strong.R)+'R',26,ink,true)
    +text(1093,800,'All three checks    '+signed(controls.combined.R)+'R',26,ink,true)
    +text(44,848,'Requiring a strong reaction, checking for nearer targets and rechecking the zone at entry gave '+signed(charts.combined.R)+'R on the screenshots.',21,muted)
    +text(44,901,'Simulated at 0.06 lots using recorded bid and ask quotes after a two-second delay. Scores are out of 100. No broker orders.',18,muted);
  return g;
}

export async function render(plots, comparison, stats) {
  if (plots.length !== 7) throw new Error('These annotations belong to the October baseline only.');
  await save('overview',1510,941,overview(plots,stats));
  await save('alternative',1560,842,detail(comparison));
  for (const p of plots) await save('trade-'+order(p.number),1560,842,detail(p));
}

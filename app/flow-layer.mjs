export function profileWidth(w,count){
  return count ? Math.min(148*count,w*(count===2 ? .34 : .22)) : 0;
}

// A native series primitive follows pan, price scaling, inverted/log charts
// and chart image export. It never inserts prices or whitespace into the series.
export function flowLayer(chart, series, data, config, dark, getBars) {
  const renderer = {draw(target) {
    target.useMediaCoordinateSpace(({context:ctx,mediaSize:{width:w,height:h}})=>{
      const bars=getBars();
      if (w<90 || h<60 || !bars.length) return;
      const {rows,volume,time,events,prev}=data;
      const y = v=>series.priceToCoordinate(v);
      const scale=chart.timeScale();
      const x = t=>{
        let lo=0,hi=bars.length;
        while(lo<hi){
          const mid=(lo+hi)>>1;
          if(bars[mid].time<t) lo=mid+1;
          else hi=mid;
        }
        if(!lo && t<bars[0]?.time) return 0;
        return scale.timeToCoordinate(bars[lo]?.time??t)??w;
      };
      const accent=dark?'#aba8ff':'#504ac7';
      const teal=dark?'#5bd1c3':'#077d70';
      const red=dark?'#fa879b':'#be3e59';
      const amber=dark?'#efbf6c':'#a36c12';
      const paper=dark?'#151922':'#ffffff';
      const fieldCount=Number(config.profile)+Number(config.tpo);
      const span=profileWidth(w,fieldCount);
      const column=span/Math.max(1,fieldCount);
      const rowEnd=w-5;
      const start=w-span-5;
      const anchor=Math.max(0,x(data.start));
      ctx.save();
      ctx.font='600 11px "Segoe UI", sans-serif';
      ctx.textBaseline='middle';
      const used=[];
      function text(label,at,Y,ink) {
        if(Y<8||Y>h-8||used.some(v=>Math.abs(Y-v.y)<15 && Math.abs(at-v.x)<95))return;
        const len=ctx.measureText(label).width;
        const left=Math.max(2,Math.min(at,w-len-8));
        ctx.globalAlpha=.93;
        ctx.fillStyle=paper;
        ctx.fillRect(left-2,Y-7,len+6,14);
        ctx.fillStyle=ink;
        ctx.globalAlpha=1;
        ctx.fillText(label,left+1,Y);
        used.push({x:at,y:Y});
      }
      function guide(price,ink,label,from=anchor,dash=[4,4],to=start){
        const Y=y(price);
        if(Y==null||Y<0||Y>h||from>=to)return;
        ctx.beginPath();ctx.setLineDash(dash);
        ctx.strokeStyle=ink;ctx.globalAlpha=.65;
        ctx.moveTo(from,Y);ctx.lineTo(to,Y);ctx.stroke();
        ctx.setLineDash([]);ctx.globalAlpha=1;
        if(label && w>410 && to-from>80) text(label,to-ctx.measureText(label).width-7,Y,ink);
      }
      const active=config.profile?volume:config.tpo?time:null;
      if(active){
        const name=config.profile?'':'TPO ';
        guide(active.poc,accent,name+'POC',anchor,[]);
        guide(active.high,accent,name+'VAH');
        guide(active.low,accent,name+'VAL');
      }
      if(config.zones && prev){
        const a=x(data.session);
        guide(prev.high,amber,'Prior high',a,[5,4]);
        guide(prev.low,amber,'Prior low',a,[5,4]);
        for(const e of events){
          const left=x(e.time+1800),right=e.broken?x(e.broken):w;
          if(left>=right||right<0) continue;
          const ink=e.lower?teal:red;
          const p=y(e.extreme),q=y(e.edge);
          ctx.fillStyle=ink;ctx.globalAlpha=e.broken ? .045 : .095;
          ctx.fillRect(left,Math.min(p,q),right-left,Math.max(2,Math.abs(p-q)));
          ctx.globalAlpha=1;
          guide(e.extreme,ink,'',left,[2,4],right);
          if(w>370 && !e.broken) text(e.lower?'Demand zone':'Supply zone',Math.max(4,left),p,ink);
        }
      }
      if(config.tpo && data.ib) {
        for(const v of [data.ib.high,data.ib.low]) guide(v,teal,'IB',x(data.session),[1,4]);
      }
      for(const signal of data.signals){
        const at=x(signal.time);
        if(at>0 && at<w)text(signal.up?'Δ ↑':'Δ ↓',at,y(signal.price),signal.up?teal:red);
      }
      if(fieldCount){
        const maxActivity=volume?rows[volume.peak].activity:1;
        const maxTime=rows[time.peak].tpo;
        const maxDelta=Math.max(1,...rows.map(r=>Math.abs(r.net)));
        rows.forEach((r,i)=>{
          const a=y(r.low), b=y(r.high);
          if(a==null||b==null||Math.min(a,b)>h||Math.max(a,b)<0)return;
          const top=Math.min(a,b), height=Math.max(.7,Math.abs(a-b)-.65);
          if(config.profile && volume && r.activity>0){
            const right=config.tpo?start+column-3:rowEnd;
            const len=(column-5)*r.activity/maxActivity;
            ctx.fillStyle=accent;
            ctx.globalAlpha=i===volume.peak ? .87 : i>=volume.from&&i<=volume.to ? .40 : .17;
            ctx.fillRect(right-len,top,len,height);
            if(config.delta && data.basis==='bid' && r.net){
              const size=Math.min(len,Math.abs(r.net)/maxDelta*(column-5)*.55);
              ctx.fillStyle=r.net>0?teal:red;ctx.globalAlpha=.84;
              ctx.fillRect(right-size,top,size,height);
            }
          }
          if(config.tpo && r.tpo){
            const dx=(column-4)/maxTime;
            ctx.fillStyle=r.tpo===1?amber:teal;
            ctx.globalAlpha=i===time.peak ? .85 : i>=time.from&&i<=time.to ? .44 : .18;
            if(dx<2) ctx.fillRect(rowEnd-dx*r.tpo,top,dx*r.tpo,height);
            else for(let j=0;j<r.tpo;j++) ctx.fillRect(rowEnd-(r.tpo-j)*dx,top,dx-.7,height);
            if(dx>9 && height>=11) {
              ctx.fillStyle=paper;
              ctx.globalAlpha=1;
              r.visits.forEach((k,j)=>ctx.fillText('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[k%52],
                rowEnd-(r.tpo-j)*dx+dx/2-4,top+height/2));
            }
          }
        });
        if(config.profile && config.nodes && w>560) {
          for(const node of data.nodes.slice(0,10)){
            const r=rows[node.i];
            text(node.type,start+1,y((r.low+r.high)/2),accent);
          }
        }
      }
      ctx.restore();
    });
  }};
  const views=[{zOrder:()=> 'bottom',renderer:()=>renderer}];
  return {paneViews:()=>views};
}

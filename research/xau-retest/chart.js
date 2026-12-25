function ln(x,y,u,v,col,attrs=""){
 return `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="${col}" ${attrs}/>`;
}
function txt(x,y,str,color=colors.sub,size=12,anc="middle",w=440){
 return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${color}" text-anchor="${anc}">${plain(str)}</text>`;
}
function box(x,y,w,h,c,extra=""){
 return `<rect x="${x}" y="${y}" width="${Math.max(0,w)}" height="${Math.max(0,h)}" fill="${c}" ${extra}/>`;
}
function tickSize(raw){
 const b=Math.pow(10,Math.floor(Math.log10(Math.max(.001,raw))));
 return b*[1,2,2.5,5,10].find(n=>n>=raw/b);
}
function apart(labels,top,bottom,dy){
 let level=top-dy;
 labels.sort((a,b)=>a.y-b.y);
 for(const item of labels){item.loc=Math.max(level+dy,item.y);level=item.loc}
 level=bottom+dy;
 for(const item of labels.slice().reverse()){item.loc=Math.min(level-dy,item.loc);level=item.loc}
 return labels;
}
function plotBars(svg,bars,config){
 const W=Math.round(svg.clientWidth),H=Math.round(svg.clientHeight);
 if(W<120||H<100||!bars.length)return;
 const mobile=W<500,md=W<760;
 const top=mobile?57:45,base=H-33,axis=W-(mobile?68:83),edge=mobile?7:16;
 const levels=config.levels||[];
 const zone=config.zone;
 const prices=bars.flatMap(b=>[b[2],b[3]]).concat(levels.map(o=>o.price),zone?[zone.lo,zone.hi]:[],config.extra||[]);
 let lo=Math.min(...prices),hi=Math.max(...prices);
 const space=Math.max(30,(hi-lo)*.105);
 lo-=space;hi+=space;
 const width=axis-edge,step=width/(bars.length+(md?3.4:5.5));
 const x=i=>edge+step*(i+.52),y=p=>base-(p-lo)/(hi-lo)*(base-top);
 const end=x(bars.length-1);
 const timeSize=mobile?10.5:12;
 const d=t=>bars.findIndex(b=>b[0]>=t);
 const rulers=apart(levels.map(o=>({...o,y:y(o.price)})),top+10,base-10,md?28:31);
 let layers="";
 if(config.highlight){
   const left=d(config.highlight[0]);
   const right=d(config.highlight[1]);
   if(left>=0)layers+=box(x(left)-step/2,top,(right<0?end+step/2:x(right)-step/2)-(x(left)-step/2),base-top,"#acaaff","opacity='.055'");
 }
 const gridStep=tickSize((hi-lo)/Math.max(4,(base-top)/43));
 for(let p=Math.ceil(lo/gridStep)*gridStep;p<hi;p+=gridStep){
   const h=y(p);
   layers+=ln(0,h,axis,h,colors.grid);
   if(rulers.every(z=>Math.abs(z.loc-h)>19))layers+=txt(W-9,h+4,px(p),"#8896aa",timeSize,"end");
 }
 const tickCount=Math.max(3,Math.floor(width/(mobile?74:108)));
 const every=Math.ceil(bars.length/tickCount);
 for(let i=0;i<bars.length;i+=every){
   const h=Math.max(edge+17,x(i));
   const text=config.origin&&config.tf==="H1"?date(bars[i][0],false)+" "+hm(bars[i][0]).slice(0,2)+"h":hm(bars[i][0]);
   if(h+23>=axis)continue;
   layers+=ln(h,top,h,base,colors.grid)+txt(h,base+21,text,"#92a1b5",config.tf==="H1"?10.5:timeSize);
 }
 layers+=ln(axis,top,axis,base,colors.line)+ln(0,base,axis,base,colors.line);
 if(zone){
   let a=y(zone.hi),b=y(zone.lo);
   const begin=Math.max(0,d(zone.start)),zLeft=begin?x(begin)-step/2:0;
   layers+=box(zLeft,a,axis-zLeft,b-a,zone.color,"opacity='.105'")+ln(zLeft,a,axis,a,zone.color,"stroke-opacity='.55' stroke-dasharray='4 4'")+ln(zLeft,b,axis,b,zone.color,"stroke-opacity='.55' stroke-dasharray='4 4'");
 }
 const gaps=[];
 for(let i=0;i<bars.length;i++){
   const [at,o,h,l,c]=bars[i],cx=x(i),co=c>=o?"#3dc4a1":"#eb6e83";
   const w=Math.max(.9,Math.min(14,step*.65));
   if(!config.origin&&i>0&&at-bars[i-1][0]>60)gaps.push(cx-step*.5);
   layers+=ln(cx,y(h),cx,y(l),co,`stroke-width="${step>7?1.22:1}"`);
   layers+=box(cx-w/2,Math.min(y(o),y(c)),w,Math.max(1.25,Math.abs(y(o)-y(c))),co,step>7?"rx='.85'":"");
 }
 for(const gap of gaps)layers+=ln(gap,top,gap,base,colors.gold,"stroke-dasharray='2 4' stroke-opacity='.8'")+txt(gap,top-5,"Gap",colors.gold,10);
 if(zone){
   const left=d(zone.start);
   const zoneWidth=axis-(left>0?x(left):0);
   const zx=Math.max(8,left>0?x(left)+3:0);
   const zy=Math.max(top+10,Math.min(base-10,(y(zone.lo)+y(zone.hi))/2));
   const zw=mobile?55:68;
   if(zoneWidth>zw+3){
     layers+=box(zx,zy-10,zw,20,"#152330","rx='4' opacity='.93'")+txt(zx+zw/2,zy+4,zone.name,zone.color,mobile?10:11.5,"middle",600);
   }
 }
 for(const r of rulers){
   const t=r.at===undefined?0:Math.max(0,d(r.at));
   const ax=axis+3,tx=ax+(W-ax-4)*.5;
   const text=r.label;
   layers+=ln(r.fromLeft?0:x(t),r.y,axis-4,r.y,r.color,`stroke-opacity='.86' stroke-width='1.15' stroke-dasharray='${r.solid?"1 0":"6 4"}'`);
   layers+=ln(axis-4,r.y,ax,r.loc,r.color);
   layers+=box(ax,r.loc-13,W-ax-4,26,r.color,"rx='4'");
   layers+=txt(tx,r.loc-2,text,"#121a22",9.3,"middle",620)+txt(tx,r.loc+10,px(r.price),"#10151d",mobile?10.7:11.7,"middle",700);
 }
 if(config.mark){
   const m=config.mark;
   const point=(i,price,color,size=4)=>`<circle cx="${x(i)}" cy="${y(price)}" r="${size}" fill="${color}" stroke="#111823" stroke-width="1.6"/>`;
   if(m.touch>=0&&m.touch<bars.length){
     const tm=x(m.touch),v=bars[m.touch];
     let h=m.d>0?y(v[3])+5:y(v[2])-5;
     const dir=m.d>0?1:-1;
     const labelHeight=h+dir*19;
     layers+=ln(tm,h,tm,h+dir*9,colors.gold,"stroke-width='1.2'");
     if(labelHeight<base+2&&labelHeight>top-1)layers+=txt(tm,labelHeight+3,"Touch",colors.gold,10.6,"middle",550);
   }
   if(m.signal>=0&&m.signal<bars.length){
     const q=bars[m.signal],baseY=y(q[4]);
     layers+=`<circle cx="${x(m.signal)}" cy="${baseY}" r="4.5" fill="#141923" stroke="${colors.gold}" stroke-width="2"/>`;
   }
   if(m.entry>=0&&m.entry<bars.length){
     const fy=y(m.fill),xp=x(m.entry);
     layers+=point(m.entry,m.fill,colors.purple,4.7);
     if(m.exit!==null){
       const out=bars.length-1;
       layers+=ln(xp,fy,x(out),y(m.exit),m.tint,"stroke-dasharray='3 4' stroke-width='1.5'")+point(out,m.exit,m.tint,5);
     }
   }
 }
 const wrap=`<g id="${svg.id}-read"></g>`;
 svg.setAttribute("viewBox",`0 0 ${W} ${H}`);svg.innerHTML=layers+wrap;
 const label=$(config.label||"ohlc");
 function ohlc(a){
   if(!label)return;
   const c=a[4]>=a[1]?"up":"loss";
   label.innerHTML=`<em>${config.origin?date(a[0],false)+" ":""}${hm(a[0])} ${config.tf||"M1"}</em>`+["O","H","L","C"].map((n,i)=>`<span><span>${n}</span><b class="${c}">${px(a[i+1])}</b></span>`).join("");
 }
 ohlc(bars.at(-1));
 const linebox=$(svg.id+"-read");
 svg.onpointermove=e=>{
   const rect=svg.getBoundingClientRect(),cx=e.clientX-rect.left,cy=e.clientY-rect.top;
   if(cx>axis||cy<top||cy>base){svg.onpointerleave();return}
   const index=Math.min(bars.length-1,Math.max(0,Math.floor((cx-edge)/step))),q=bars[index],p=x(index);
   const v=lo+(base-cy)*(hi-lo)/(base-top);
   const place=Math.min(axis-30,Math.max(30,p));
   linebox.innerHTML=ln(p,top,p,base,"#8692a6","stroke-dasharray='4 4'")+ln(0,cy,axis,cy,"#8692a6","stroke-dasharray='4 4'")+box(place-25,base+3,50,23,"#384258","rx='4'")+txt(place,base+19,hm(q[0]),colors.text,11)+box(axis+1,cy-12,W-axis-3,24,"#384258","rx='4'")+txt((W+axis)/2,cy+4,px(v),colors.text,11);
   ohlc(q);
 };
 svg.onpointerleave=()=>{linebox.innerHTML="";ohlc(bars.at(-1))};
}
function draw(t,v){
 const lv=v.entered?[{label:"Target",price:t.TP,color:colors.up,at:t.when},{label:"Entry",price:t.fill,color:colors.purple,at:t.when,solid:true},{label:"Stop",price:t.SL,color:colors.loss,at:t.when}]:[];
 if(!v.entered)lv.push({label:"Edge",price:t.edge,color:colors[t.d>0?"up":"loss"],fromLeft:true});
 const d=t.d>0,tf=v.origin?t.tf:"M1";
 const origin=t.k==="B"?t.block_time:t.formed;
 const far=t.k==="A"&&t.source==="Europe"||t.k==="C"?t.formed+21600:origin+(tf==="H1"?3600:60);
 const band={lo:Math.min(t.far,t.edge),hi:Math.max(t.far,t.edge),name:zone(t),start:v.origin?origin:t.known,color:d?colors.up:colors.loss};
 const marks=v.origin?null:{touch:t.touch_ix,signal:t.entry_ix-1,d:t.d,entry:t.entry_ix,fill:t.fill,exit:v.closed?t.exit_price:null,tint:t.net>0?colors.up:colors.loss};
 $("chart").setAttribute("aria-label",tf+" bid candles for "+date(t.when)+". "+caption(t)+(v.entered?". Entry "+px(t.fill)+", stop "+px(t.SL)+", target "+px(t.TP):"")+(v.closed?". "+t.result+" at "+px(t.exit_price):""));
 plotBars($("chart"),v.bars,{levels:lv,origin:v.origin,tf,zone:band,mark:marks,highlight:v.origin?[origin,far]:null,extra:v.closed?[t.exit_price]:[]});
}

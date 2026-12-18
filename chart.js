let liveFrame=null, liveUpdating=false;
const $ = id => document.getElementById(id);
const daily = JSON.parse($('daily').textContent);
const fmt = n => n.toFixed(2);
const sign = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const mark = r => r.gg ? 'GG' : r.signal;
const markColor = r => r.gg ? 'gg' : sign(r.side);
let minDay = 27;
let data = [], current = '', idx, size = 30, start, stop, events = [];
let geometry = null;
let showYby=true;
$('yCandles').onclick=()=>{
  showYby=!showYby;
  $('yCandles').setAttribute('aria-pressed',String(showYby));
  plot();
};

// 广场末日采用小窗入选结果。个股页和历史 K 线只标示形态，不修改 GS 或小窗名单。
function candleMatch(prices,i,item,sym){
  if(i===prices.length-1 && !item.shapeOnly)return !!item.y;
  if(!i||sym.startsWith('sh68')||/ST|退/.test(item.name))return false;
  const t=prices[i],y=prices[i-1];
  const limit=sym.startsWith('sz30')?1195:1095;
  return t.volume>0 && y.c<y.o && t.c>t.o && t.c>y.o &&
    Math.round(t.c*1000)*1000 < Math.round(y.c*1000)*limit;
}

function loadStock(sym,refresh=false) {
  // 盘中自动刷新时锚定原选中日与相对位置，避免回看历史时跳回最新一天。
  const keep=refresh&&current===sym&&data[idx]&&idx!==data.length-1
    ?{date:data[idx].d,offset:idx-start}:null;
  if(current!==sym)cancelChartInput();
  const item = daily[sym];
  const field = item.kind === '前复权' ? 'qfqday' : 'day';
  const rawOnly=item.bars.length<28;
  minDay=rawOnly?0:27;
  const prices=rawOnly?item.bars.map(([d,o,c,h,l,volume])=>({d,o,c,h,l,volume})):
    parseDaily({data:{[sym]:{[field]:item.bars}}},item.code).prices;
  // 计算始终使用整段快照，切换窗口只截取要绘制的部分。
  data = compute(prices);
  for (let i=0; i<data.length; i++) {
    const v = prices[i].volume;
    data[i].yby=candleMatch(prices,i,item,sym);
    data[i].shares = v * (sym.startsWith('sh68') ? 1 : 100);
    if (i>=5) {
      const avg=prices.slice(i-5,i).reduce((s,row)=>s+row.volume,0)/5;
      data[i].ratio=v/avg;
    }
  }
  current=sym;
  $('name').textContent=item.name;
  $('code').textContent=item.code;
  $('kind').textContent=item.kind;
  events=[];
  for(let i=data.length-1;i>=minDay;i--) if(mark(data[i])) events.push(i);
  $('histTitle').textContent=item.name+' · 历史信号';
  $('more').textContent='全部 '+events.length+' 条';
  $('more').disabled=!events.length;
  const eventBtn=(i,full)=>{
    const r=data[i], date=full ? r.d : r.d.slice(5);
    return '<button data-i="'+i+'" aria-label="'+r.d+' '+mark(r)+'"><span>'+date+'</span><b class="'+markColor(r)+'">'+mark(r)+'</b>'+
      (full?'<span>'+fmt(r.c)+'</span><span class="gg">活 '+fmt(r.active)+'</span>':'')+'</button>';
  };
  $('hist').innerHTML=events.slice(0,4).map(i=>eventBtn(i,false)).join('');
  if(!events.length)$('hist').innerHTML='<small style="grid-column:1/-1">'+(rawOnly?'日线不足 28 根，暂不判断 GS 信号':'当前没有已确认的 GS 信号')+'</small>';
  $('histRows').innerHTML=events.map(i=>eventBtn(i,true)).join('');
  if(keep){
    const day=data.findIndex(v=>v.d===keep.date);
    if(day>=minDay){
      start=Math.max(minDay,Math.min(day-keep.offset,data.length-size));
      stop=Math.min(data.length,start+size);
      pos(day);return;
    }
  }
  pos(data.length-1,true);
}

function pos(i,reset=false) {
  if(!data.length) return;
  idx=Math.min(data.length-1,Math.max(minDay,i));
  if(reset||idx<start||idx>=stop){
    start=Math.max(minDay,Math.min(idx-Math.floor(size*.65),data.length-size));
    stop=Math.min(data.length,start+size);
  }
  const r=data[idx];
  $('back').disabled=start===minDay;
  $('next').disabled=stop===data.length;
  $('now').disabled=idx===data.length-1;
  updatePanHint();
  document.querySelectorAll('[data-count]').forEach(b=>{
    const n=+b.dataset.count, available=Math.min(n,data.length-minDay);
    b.hidden=n>30 && data.length-minDay<=(n===60?30:60);
    b.setAttribute('aria-pressed',String(!b.hidden&&available===Math.min(size,data.length-minDay)));
    b.textContent=available+'日';
    b.title=available<n?'可展示 '+available+' 个交易日，另有 27 日用于计算':'显示 '+n+' 个交易日';
  });
  $('date').textContent=liveFrame?.intraday&&r.d===liveFrame.date?r.d.slice(5)+' '+liveFrame.quotes[current].t:r.d;
  $('close').textContent=fmt(r.c); $('close').className=sign(r.pct);
  $('ret').textContent=(r.pct>0?'+':'')+fmt(r.pct)+'%'; $('ret').className=sign(r.pct);
  $('signal').textContent=r.gg?'GG · 紫柱放量':r.signal?(r.signal==='G'?'G · 转强':'S · 转弱'):r.side>0?'G 后转强':r.side<0?'S 后转弱':'等待确认';
  $('signal').className=markColor(r);
  const y=daily[current].y, g=daily[current].gInfo;
  const forGG=!!g&&(document.querySelector('[data-view="gg"]')?.getAttribute('aria-pressed')==='true'||($('chart').classList.contains('searchChart')&&!y));
  $('proof').hidden=!(forGG||y)||idx!==data.length-1;
  $('proof').classList.toggle('ggProof',forGG);
  $('proof').setAttribute('aria-label',forGG?'查看 GG 观察依据':'查看阳包阴入选依据');
  if(forGG&&!$('proof').hidden){
    $('proof').innerHTML='<b>'+(g.primary?'优先观察':'GG 依据')+'</b><span>量 '+g.ratio.toFixed(2)+'×</span><span>活 '+fmt(g.active)+'</span><span>换 '+(g.turn==null?'—':fmt(g.turn))+'%</span><span>›</span>';
  }else if(!$('proof').hidden){
    $('proof').innerHTML='<b>阳包阴</b><span>昨 '+fmt(y.yo)+' → '+fmt(y.yc)+'</span><span>今 '+fmt(y.op)+' → '+fmt(y.price)+'</span><span>›</span>';
  }
  if(!minDay){
    $('signal').textContent='日线不足 28 根';
    if(!idx)$('ret').textContent='—';
  }
  $('ohlc').innerHTML='<span>开 <b>'+fmt(r.o)+'</b></span><span>高 <b>'+fmt(r.h)+'</b></span><span>低 <b>'+fmt(r.l)+'</b></span>'+
    '<span class="break"></span><span class="fast">决策 '+fmt(r.fast)+'</span><span class="slow">牛熊 '+fmt(r.slow)+'</span>';
  if(!minDay)$('ohlc').querySelectorAll('.break,.fast,.slow').forEach(el=>el.remove());
  document.querySelectorAll('[data-i]').forEach(b=>b.classList.toggle('current',+b.dataset.i===idx));
  plot();
}

function plot() {
  const box=$('plot'), W=box.clientWidth, H=box.clientHeight;
  if(!W||!H||!data.length||!current) return;
  const seg=data.slice(start,stop), r=data[idx];
  const lo=Math.min(...seg.map(v=>Math.min(v.l,v.fast,v.slow)));
  const hi=Math.max(...seg.map(v=>Math.max(v.h,v.fast,v.slow)));
  const maxVol=Math.max(...seg.map(v=>v.shares));
  const maxAct=Math.max(8,...seg.map(v=>v.active));
  const left=hi>=100?49:42, right=W-3, step=(right-left)/seg.length;
  geometry={left,step};
  const pEnd=Math.round(H*.54), volEnd=Math.round(H*.755), aEnd=H-1;
  const X=i=>left+(i+.5)*step;
  const Y=v=>pEnd-23-(v-lo)*(pEnd-47)/(hi-lo||1);
  const V=v=>volEnd-5-v*(volEnd-pEnd-29)/maxVol;
  const A=v=>aEnd-v*(aEnd-volEnd-25)/maxAct;
  const cx=X(idx-start), cy=Y(r.c), barWidth=Math.max(1.15,Math.min(24,step*.63));
  const up='#ff6877',down='#33c9a0',purple='#d888ff',grid='#283141',muted='#91a0b7',bg='#121720';
  const ink=v=>v.side>0?up:v.side<0?down:'#93a3be';
  const num=n=>+n.toFixed(2);
  let p='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" aria-hidden="true">';
  function line(x,y,xx,yy,c,w=1,dash='') {
    p+='<path d="M'+num(x)+' '+num(y)+' L'+num(xx)+' '+num(yy)+'" fill="none" stroke="'+c+'" stroke-width="'+w+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
  }
  function rect(x,y,w,h,fill,radius=0,extra='') {
    p+='<rect x="'+num(x)+'" y="'+num(y)+'" width="'+num(w)+'" height="'+num(h)+'" fill="'+fill+'" rx="'+radius+'" '+extra+'/>';
  }
  function label(x,y,str,c=muted,align='start',font=11,weight=440) {
    p+='<text x="'+num(x)+'" y="'+num(y)+'" fill="'+c+'" text-anchor="'+align+'" font-size="'+font+'" font-weight="'+weight+'">'+str+'</text>';
  }
  const gold=showYby&&r.yby;
  const highlighted=showYby&&seg.some(v=>v.yby);
  if(highlighted){
    p+='<defs><linearGradient id="yangGold" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffe59a"/><stop offset=".38" stop-color="#ffca52"/><stop offset="1" stop-color="#ffa527"/></linearGradient></defs>';
  }
  rect(cx-step/2,1,step,aEnd-1,gold?'var(--yby-band)':'#25243a');
  const gridCount=H>470?5:4;
  for(let j=0;j<gridCount;j++){
    const v=lo+j*(hi-lo)/(gridCount-1);
    line(left,Y(v),right,Y(v),grid);
    if(Math.abs(cy-Y(v))>16)label(left-6,Y(v)+3,fmt(v),muted,'end',10);
  }
  for(let j=0;j<=4;j++){
    const x=left+j*(right-left)/4;
    line(x,3,x,pEnd,grid,.8,'3 4');
  }
  for(const y of [pEnd,volEnd,aEnd])line(0,y,W,y,grid);
  line(left,V(maxVol),right,V(maxVol),grid,.8,'3 4');
  const formatVol=n=>n>=1e8?fmt(n/1e8)+'亿':fmt(n/1e4)+'万';
  label(1,pEnd+16,'成交量',muted,'start',11);
  label(left+6,pEnd+16,formatVol(r.shares)+'股','#dae2f0','start',11);
  label(right,pEnd+16,r.ratio?'放量 '+r.ratio.toFixed(3)+'×':'前 5 日数据不足','#c3cef0','end',11);
  label(1,volEnd+16,'活跃度',muted,'start',11);
  label(left+6,volEnd+16,idx?fmt(r.active):'—',purple,'start',11,640);
  label(right,volEnd+16,'参考线 3 / 6',muted,'end',10);
  for(const v of [3,6]){
    line(left,A(v),right,A(v),v===6?'#694b81':'#464468',.95,'3 3');
    const dy=A(3)-A(6);
    label(left-6,A(v)+3+(v===3?1:-1)*Math.max(0,(11-dy)/2),String(v),'#bda5d6','end',10);
  }
  for(const key of (minDay?['fast','slow']:[])){
    const points=seg.map((v,i)=>num(X(i))+','+num(Y(v[key]))).join(' ');
    p+='<polyline fill="none" stroke="'+(key==='fast'?'#f2c268':'#6db9f0')+'" stroke-linejoin="round" stroke-width="1.45" points="'+points+'"/>';
  }
  seg.forEach((v,i)=>{
    const x=X(i), color=ink(v), body=Math.max(1,Math.abs(Y(v.o)-Y(v.c)));
    if(!showYby||!v.yby){
      line(x,Y(v.h),x,Y(v.l),color,1);
      rect(x-barWidth/2,Math.min(Y(v.o),Y(v.c)),barWidth,body,v.c>v.o?bg:color,0,'stroke="'+color+'" stroke-width=".95"');
    }
    const volColor=v.c>=v.o?'#c45163':'#239c81';
    line(x,V(0),x,V(v.shares),volColor,barWidth);
    line(x,A(0),x,A(Math.min(v.active,3)),v.active>=3?'#e3607b':'#66758f',barWidth);
    if(v.active>3)line(x,A(3),x,A(v.active),purple,barWidth);
  });
  for(const [top,bottom] of [[0,pEnd],[pEnd+22,volEnd],[volEnd+22,aEnd]])
    line(cx,top,cx,bottom,'#a8b7cc',.85,'3 4');
  line(left,cy,right,cy,'#99a8c5',.75,'4 4');
  rect(0,cy-9,left-2,18,gold?'#ffc457':'#35425a',3);
  label((left-2)/2,cy+3.6,fmt(r.c),gold?'#251905':'#f4f6ff','middle',10,600);
  // 金色柱在十字线之上，沿用原 K 线的价位和宽度。窄屏只收紧描边和菱形。
  if(highlighted)seg.forEach((v,i)=>{
    if(!v.yby)return;
    const x=X(i), y=Y(v.c), h=Math.max(1,Y(v.o)-y);
    const d=Math.min(3.6,step*.47), tagY=Y(v.h)-7;
    p+='<g data-yby="'+v.d+'" aria-label="'+v.d+' 阳包阴">';
    if(step>=7)rect(x-barWidth/2-1.5,y-1.5,barWidth+3,h+3,'#ffbe401f',1);
    line(x,Y(v.h),x,Y(v.l),'#ffdc79',step<5?1.1:1.6);
    rect(x-barWidth/2,y,barWidth,h,'url(#yangGold)',0,'stroke="#ffe39c" stroke-width="'+(step<5?.55:1)+'"');
    p+='<path d="M'+num(x)+' '+num(tagY-d)+' l'+num(d)+' '+num(d)+' -'+num(d)+' '+num(d)+' -'+num(d)+' -'+num(d)+'Z" fill="#ffd46c" stroke="#302211" stroke-width=".65"/>';
    p+='</g>';
  });
  // 先摆放最近的信号。密集区依次尝试纵向错层、横向错位，并用引线连回对应影线。
  const placed=geometry.labels=[], dense=step<5;
  for(let i=seg.length-1;i>=0;i--){
    const v=seg[i];
    if(!mark(v))continue;
    const buy=v.gg||v.signal==='G', dir=buy?1:-1;
    const width=(v.gg?23:15)-(dense?3:0);
    const color=v.gg?'#ce94ff':buy?up:down;
    const edge=buy?Y(v.l):Y(v.h), origin=X(i);
    let best=null;
    for(let shift=0;shift<right-left;shift+=3){
      if(best && shift*1.7+10>best.cost)break;
      for(const dx of shift?[shift,-shift]:[0]){
        const x=Math.max(left+width/2,Math.min(origin+dx,right-width/2));
        let y=edge+dir*13;
        for(let j=0;j<seg.length;j++)if(Math.abs(X(j)-x)<width/2+barWidth/2+1){
          y=buy?Math.max(y,Y(seg[j].l)+12):Math.min(y,Y(seg[j].h)-12);
        }
        const near=placed.filter(m=>Math.abs(m.x-x)<(width+m.width)/2+1);
        let hit;
        while((hit=near.find(m=>Math.abs(m.y-y)<16.5)))y=hit.y+dir*17;
        if(y<8||y>pEnd-8)continue;
        const cost=Math.abs(x-origin)*1.7+Math.abs(y-edge);
        if(!best||cost<best.cost)best={x,y,cost};
      }
    }
    const {x,y}=best||{x:origin,y:edge+dir*13};
    placed.push({x,y,width,color,i});
    line(origin,edge+dir,x,y,color,.9);
  }
  for(const {x,y,width,color,i} of placed){
    const v=seg[i];
    rect(x-width/2,y-7.5,width,15,color,4,'data-mark="'+mark(v)+'" data-date="'+v.d+'"');
    label(x,y+3.5,mark(v),'#110e1d','middle',dense?9:10,760);
  }
  drawRuler(seg,W,X);
  box.setAttribute('aria-label',daily[current].name+' '+r.d+' 收盘 '+fmt(r.c)+' '+mark(r)+(gold?' 阳包阴':'')+'，显示 '+seg.length+' 根日 K 线');
  box.innerHTML=p+'</svg>';
}

function cursor(e,ruler=false){
  if(!geometry||!current)return;
  const box=$('plot').getBoundingClientRect();
  const x=e.clientX-box.left,y=e.clientY-box.top;
  // 靠边的日期文字会内移防裁切，点文字时使用它绑定的交易日。
  if(ruler&&e.clientY-$('dateRuler').getBoundingClientRect().top>=14){
    const date=geometry.dates.find(v=>Math.abs(v.cx-x)<=24);
    if(date){pos(start+date.i);return}
  }
  const label=geometry.labels.find(m=>Math.abs(m.x-x)<=m.width/2&&Math.abs(m.y-y)<=7.5);
  if(!ruler&&label){pos(start+label.i);return}
  const delta=x-geometry.left;
  const next=start+Math.min(stop-start-1,Math.max(0,Math.floor(delta/geometry.step)));
  if(next!==idx)pos(next);
}
// 刻度与每根 K 线中心对齐。先标选中日、两端和月初，再用整周补齐空位。
function drawRuler(seg,width,x){
  const ruler=$('dateRuler'),selected=idx-start;
  const months=[],weeks=[],labels=[];
  const weekIndex=d=>Math.floor((Date.parse(d)/86400000+3)/7);
  let ticks='',highlight='';
  for(let i=0;i<seg.length;i++){
    const prev=data[start+i-1]?.d,date=seg[i].d;
    const month=!prev||prev.slice(0,7)!==date.slice(0,7);
    const week=month||weekIndex(date)!==weekIndex(prev);
    if(month)months.push(i);
    else if(week)weeks.push(i);
    const cx=x(i).toFixed(2);
    ticks+='<path d="M'+cx+' 0v'+(month?14:week?10:5)+'" stroke="'+(month?'#a3b6ce':week?'#71839c':'#47556b')+'"/>';
    if(i===selected)highlight='<path d="M'+cx+' 0v14" stroke="#70ead8" stroke-width="2"/>';
  }
  const add=i=>{
    const cx=Math.min(width-24,Math.max(24,x(i)));
    if(labels.some(l=>Math.abs(l.cx-cx)<56))return;
    labels.push({cx,i});
  };
  [selected,0,seg.length-1,...months,...weeks].forEach(add);
  geometry.dates=labels;
  const text=labels.map(({cx,i})=>{
    const active=i===selected;
    return '<text x="'+cx.toFixed(2)+'" y="30" fill="'+(active?'#80eedb':'#aab9ce')+'" font-size="12" font-weight="'+(active?650:450)+'" text-anchor="middle">'+seg[i].d.slice(5)+'</text>';
  }).join('');
  ruler.setAttribute('aria-label','日期尺，'+seg[0].d+' 至 '+seg.at(-1).d+'，按住左右滑动平移日线');
  ruler.innerHTML='<svg aria-hidden="true" viewBox="0 0 '+width+' 40" preserveAspectRatio="none">'+ticks+highlight+text+'</svg>';
}

// 保持选中位置及窗口宽度不变。只移动整根日 K，成交量、活跃度、信号和日期同步刷新。
function panChart(delta){
  if(!current||!data.length||!delta)return false;
  const move=Math.max(minDay-start,Math.min(data.length-stop,delta));
  if(!move)return false;
  start+=move;stop+=move;
  pos(idx+move);
  return true;
}

let gesture=null,hold=null;
function updatePanHint(){
  if(!data[idx])return;
  const moving=gesture?.action==='pan'||hold;
  const n=stop-start;
  const custom=![30,60,100].includes(size);
  $('plot').dataset.range=n+' 日';
  $('panHint').textContent=pinch?n+' 根日 K':moving?data[idx].d:
    start===minDay&&stop===data.length?'已显示全部日线':
    custom?n+' 日 · 双指缩放':'长按连移 · 双指缩放';
}
function stopHold(){
  if(!hold)return;
  clearTimeout(hold.timer);
  hold.el.classList.remove('holding');
  hold=null;
  updatePanHint();
}
function stopGesture(){
  if(!gesture)return;
  clearTimeout(gesture.timer);
  cancelAnimationFrame(gesture.frame);
  gesture=null;
  $('chart').classList.remove('panning');
  updatePanHint();
}
function cancelChartInput(){
  stopHold();stopGesture();stopPinch();
}
// 捏合只改变可见窗口。两指中点下的交易日随手势保持在原来的相对位置。
let pinch=null;
function stopPinch(){
  if(!pinch)return;
  cancelAnimationFrame(pinch.frame);
  pinch=null;
  $('chart').classList.remove('pinching');
  updatePanHint();
}
function fingers(touches){
  const a=touches[0],b=touches[1];
  const box=$('plot').getBoundingClientRect();
  const center=(a.clientX+b.clientX)/2-box.left;
  return {
    span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),
    fraction:Math.max(0,Math.min(1,(center-geometry.left)/(box.width-geometry.left-3)))
  };
}
function paintPinch(s){
  if(pinch!==s||s.sym!==current||!data.length)return;
  s.frame=0;
  const total=data.length-minDay;
  const count=Math.min(total,Math.max(10,Math.min(s.limit,Math.round(s.count*s.span/Math.max(1,s.last.span)))));
  const first=Math.max(minDay,Math.min(data.length-count,Math.round(s.anchor-s.last.fraction*count)));
  if(first===start&&count===stop-start)return;
  size=count;
  start=first;stop=first+count;
  pos(Math.min(stop-1,Math.max(start,s.selected)));
}
function startPinch(e){
  if(e.touches.length!==2||!current||!data.length||!geometry||pinch)return;
  if(!Array.from(e.touches).every(t=>t.target.closest?.('#plot,#dateRuler')))return;
  if(e.cancelable)e.preventDefault();
  cancelChartInput();
  const {span,fraction}=fingers(e.touches),count=stop-start;
  if(span<8)return;
  // 小屏保证柱间有间距，放大后仍可切回 30、60、100 日。
  const limit=Math.max(count,100,Math.min(250,Math.floor(geometry.step*count/2)));
  pinch={sym:current,count,limit,selected:idx,anchor:start+fraction*count,span,frame:0};
  $('chart').classList.add('pinching');
  updatePanHint();
}
function movePinch(e){
  const s=pinch;
  if(!s)return;
  if(e.cancelable)e.preventDefault();
  if(e.touches.length!==2){stopPinch();return}
  const coords=fingers(e.touches);
  if(!s.last&&Math.abs(coords.span-s.span)<3)return;
  s.last=coords;
  if(!s.frame)s.frame=requestAnimationFrame(()=>paintPinch(s));
}
function endPinch(e){
  if(!pinch)return;
  if(e.cancelable)e.preventDefault();
  if(pinch.frame&&e.type!=='touchcancel')paintPinch(pinch);
  stopPinch();
}
// 仅在图中接管两指手势，保留单指上下滚动及页面其他区域的原生缩放。
for(const area of [$('plot'),$('dateRuler')]){
  for(const [event,fn] of Object.entries({touchstart:startPinch,touchmove:movePinch,touchend:endPinch,touchcancel:endPinch})){
    area.addEventListener(event,fn,{passive:false});
  }
  for(const event of ['gesturestart','gesturechange']){
    area.addEventListener(event,e=>e.preventDefault(),{passive:false});
  }
}

function bindStep(el,direction){
  // 鼠标和触摸按下立即移动一次，避免松手生成的 click 再走一根。
  el.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||el.disabled)return;
    cancelChartInput();
    el.setPointerCapture(e.pointerId);
    const state=hold={id:e.pointerId,el,count:0};
    el.classList.add('holding');
    function step(){
      if(hold!==state)return;
      if(el.disabled||!el.getClientRects().length||!panChart(direction)||el.disabled){
        stopHold();return;
      }
      ++state.count;
      state.timer=setTimeout(step,state.count===1?360:state.count<9?115:70);
    }
    step();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
    el.addEventListener(event,e=>{if(hold?.el===el&&hold.id===e.pointerId)stopHold()});
  }
  el.addEventListener('click',e=>{if(e.detail===0&&!el.disabled)panChart(direction)});
  el.addEventListener('contextmenu',e=>e.preventDefault());
}

function bindDrag(el,ruler){
  function activate(state){
    if(gesture!==state)return;
    state.action='pan';
    $('chart').classList.add('panning');
    updatePanHint();
  }
  function slide(state){
    state.frame=0;
    // 手指向右，图随手指向右，左边露出更早的交易日。
    const target=state.first+Math.round((state.x-state.last)/state.step);
    panChart(target-start);
  }
  el.addEventListener('pointerdown',e=>{
    if(pinch||!e.isPrimary||e.button!==0||!current||!geometry)return;
    cancelChartInput();
    el.setPointerCapture(e.pointerId);
    const state=gesture={id:e.pointerId,el,x:e.clientX,y:e.clientY,last:e.clientX,
      step:geometry.step,first:start,action:'pending',frame:0};
    state.timer=setTimeout(()=>activate(state),300);
  });
  el.addEventListener('pointermove',e=>{
    const s=gesture;
    if(s?.el!==el||s.id!==e.pointerId)return;
    const dx=e.clientX-s.x,dy=e.clientY-s.y;
    if(s.action==='pending'){
      if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
      clearTimeout(s.timer);
      if(Math.abs(dy)>Math.abs(dx)&&e.pointerType==='touch'){stopGesture();return}
      if(ruler)activate(s);
      else s.action='inspect';
    }
    if(s.action==='inspect'){cursor(e);return}
    s.last=e.clientX;
    if(!s.frame)s.frame=requestAnimationFrame(()=>slide(s));
  });
  el.addEventListener('pointerup',e=>{
    const s=gesture;
    if(s?.el!==el||s.id!==e.pointerId)return;
    if(s.action==='pan'){
      cancelAnimationFrame(s.frame);
      s.last=e.clientX;
      slide(s);
    }else cursor(e,ruler);
    stopGesture();
  });
  for(const event of ['pointercancel','lostpointercapture']){
    el.addEventListener(event,e=>{if(gesture?.el===el&&gesture.id===e.pointerId)stopGesture()});
  }
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
bindStep($('back'),-1);
bindStep($('next'),1);
bindDrag($('dateRuler'),true);
bindDrag($('plot'),false);
$('viewer').addEventListener('close',cancelChartInput);
window.addEventListener('blur',cancelChartInput);
window.addEventListener('pagehide',cancelChartInput);
document.addEventListener('visibilitychange',cancelChartInput);
$('now').onclick=()=>pos(data.length-1,true);
$('tabs').onclick=e=>{
  const b=e.target.closest('[data-count]');
  if(b){size=+b.dataset.count;pos(idx,true)}
};
$('more').onclick=()=>{$('history').showModal();$('history').scrollTop=0};
for(const id of ['hist','histRows']) $(id).onclick=e=>{
  const b=e.target.closest('[data-i]');
  if(!b)return;
  if($('history').open)$('history').close();
  pos(+b.dataset.i,true);
};
new ResizeObserver(()=>plot()).observe($('plot'));

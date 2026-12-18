let liveFrame=null, liveUpdating=false;
const $ = id => document.getElementById(id);
const daily = JSON.parse($('daily').textContent);
const fmt = n => n.toFixed(2);
const sign = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const mark = r => r.gg ? 'GG' : r.signal;
const markColor = r => r.gg ? 'gg' : sign(r.side);
let minDay = 27;
let data = [], current = '', idx, size = 30, start, stop, events = [];
let pointer = null, geometry = null;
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

function loadStock(sym) {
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
  $('day').min=minDay;
  $('day').max=data.length-1;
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
  $('day').value=idx;
  $('day').setAttribute('aria-valuetext',r.d);
  $('back').disabled=idx===minDay;
  $('next').disabled=idx===data.length-1;
  $('now').disabled=$('next').disabled;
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
  const seg=data.slice(start,stop), r=data[idx], tiny=W<430;
  const lo=Math.min(...seg.map(v=>Math.min(v.l,v.fast,v.slow)));
  const hi=Math.max(...seg.map(v=>Math.max(v.h,v.fast,v.slow)));
  const maxVol=Math.max(...seg.map(v=>v.shares));
  const maxAct=Math.max(8,...seg.map(v=>v.active));
  const left=hi>=100?49:42, right=W-3, step=(right-left)/seg.length;
  geometry={left,step};
  const pEnd=Math.round(H*.54), volEnd=Math.round(H*.755), aEnd=H-23;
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
  const labels=tiny?3:5;
  for(let i=0;i<labels;i++){
    const j=Math.round(i*(seg.length-1)/(labels-1));
    const x=i===0?left:i===labels-1?right:X(j);
    label(x,H-6,seg[j].d.slice(5),muted,i===0?'start':i===labels-1?'end':'middle',10);
  }
  box.setAttribute('aria-label',daily[current].name+' '+r.d+' 收盘 '+fmt(r.c)+' '+mark(r)+(gold?' 阳包阴':'')+'，显示 '+seg.length+' 根日 K 线');
  box.innerHTML=p+'</svg>';
}

function cursor(e){
  if(!geometry||!current)return;
  const box=$('plot').getBoundingClientRect();
  const x=e.clientX-box.left,y=e.clientY-box.top;
  const label=geometry.labels.find(m=>Math.abs(m.x-x)<=m.width/2&&Math.abs(m.y-y)<=7.5);
  if(label){pos(start+label.i);return}
  const delta=x-geometry.left;
  const next=start+Math.min(stop-start-1,Math.max(0,Math.floor(delta/geometry.step)));
  if(next!==idx)pos(next);
}
$('plot').onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  pointer=e.pointerId;$('plot').setPointerCapture(pointer);cursor(e);
};
$('plot').onpointermove=e=>{if(pointer===e.pointerId)cursor(e)};
$('plot').onlostpointercapture=()=>{pointer=null};
$('day').oninput=e=>pos(+e.target.value);
$('back').onclick=()=>pos(idx-1);
$('next').onclick=()=>pos(idx+1);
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

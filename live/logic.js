function decodeCode(s) {
  if(/(?:sh(?:00|30)|sz(?:60|68))\d{4}(?!\d)/i.test(String(s||'')))return '';
  const all=String(s||'').match(/(?:^|[^0-9])(?:60[0135]|68[89]|00[0123]|30[01])[0-9]{3}(?![0-9])/g)||[];
  const choices=Array.from(new Set(all.map(t=>t.slice(-6))));
  return choices.length===1 ? choices[0] : '';
}
function market(code){return (code[0]==='6'?'sh':'sz')+code}
function parseDaily(json,code){
  const id=market(code), block=json&&json.data&&json.data[id], q=block&&block.qt&&block.qt[id];
  if(!block || (q && q[2] && String(q[2])!==code))throw Error('未能核对证券代码。');
  const k=block.qfqday||block.day;
  if(!Array.isArray(k)||k.length<28) throw Error('有效交易日不足，暂时无法计算。');
  let prev='';
  const prices=k.map(r=>{
    const d=r[0],o=Number(r[1]),c=Number(r[2]),h=Number(r[3]),l=Number(r[4]);
    if(!/^\d{4}-\d\d-\d\d$/.test(d)||d<=prev||![o,h,l,c].every(v=>Number.isFinite(v)&&v>0)||l>Math.min(o,c)||h<Math.max(o,c))throw Error('行情日期或价格不完整，请稍后重试。');
    prev=d;
    const volume=Number(r[5]);
    return {d,o,h,l,c,volume:Number.isFinite(volume)&&volume>0?volume:null};
  });
  return {name:q&&q[1]?String(q[1]).slice(0,18):code,code,kind:block.qfqday?'前复权':'日线 · 未标复权',prices};
}
function compute(prices){
  let side=0,fast=0,slow=0,waitingGG=false;
  return prices.map(({d,o,h,l,c,volume},i)=>{
    const w=(o+h+l+2*c)/5;
    fast=i?fast+(w-fast)/20:w;slow=i?slow+(w-slow)/50:w;
    const prev=prices[i-1]||prices[i],p=prev.c;
    const low=Math.min(c,o)/l-1,high=h/Math.max(c,o)-1,body=c/o-1;
    const active=i?120*Math.max(low+high,c/p-1,body+low,body+high,low,high,o/p-1):0;
    let signal='';
    if(i>=26){
      let avg=0;
      for(const n of [3,7,13,27]){let s=0; for(let j=i-n+1;j<=i;j++)s+=prices[j].c;avg+=s/n/4}
      const val=(6*c+2*o+h+l)/10,e=1e-9,u=c>o+e,b=c<o-e,f=!u&&!b;
      const holdUp=b||(u&&p<prev.o-e&&c<prev.o-e)||(u&&(c<0.99*prev.h-e||(c<prev.h-e&&c<1.016*p-e)))||(!b&&h-c>=c-o-e&&c<1.02*p-e)||(f&&h-c>=c-l-e&&c<1.05*p-e);
      const holdDown=(u&&c>0.94*p+e)||(b&&c>prev.l+e)||(!u&&c-l>=o-c-e&&c>0.98*p+e)||(f&&c-l>=h-c-e&&c>0.95*p+e);
      const next=val>avg+e&&!holdUp?1:val<avg-e&&!holdDown?-1:side;
      if(side && next!==side)signal=next===1?'G':'S';
      side=next;
    }
    // 原始 G、S 保持不变。只在实际出现 G 后等一次放量确认，先出 S 则取消。
    if(signal)waitingGG=signal==='G';
    let gg=false;
    if(waitingGG && active>3+1e-9 && volume>0 && i>=5){
      const prior=prices.slice(i-5,i);
      if(prior.every(r=>r.volume>0) && volume>prior.reduce((sum,r)=>sum+r.volume,0)/5){
        gg=true;
        waitingGG=false;
      }
    }
    return {d,o,h,l,c,active,signal,gg,side,fast,slow,pct:(c/p-1)*100};
  });
}

// 本地 file:// 和静态网站均按需加载同目录下的日线包。每个请求只写入自己的 script。
const stockBarRequests = new Map();
function loadStockPack(pack) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='bars/'+pack+'.js';
    if(location.protocol!=='file:'){
      const bytes=pack.match(/../g).map(pair=>String.fromCharCode(parseInt(pair,16))).join('');
      script.integrity='sha256-'+btoa(bytes);
    }
    const finish=(message)=>{
      clearTimeout(timer);
      script.onload=script.onerror=null;
      script.remove();
      if(message)reject(new Error(message));
      else resolve(script.stockBars);
    };
    const timer=setTimeout(()=>finish('加载日线超时，请重试。'),15000);
    script.onload=()=>finish(script.stockBars ? '' : '日线包不完整，请重试。');
    script.onerror=()=>finish('未能加载日线，请检查网络或本地 bars 文件夹后重试。');
    document.head.appendChild(script);
  });
}

// 与搜索图包.py 的 _encode 对应。逐日还原日期、四价与原成交量。
function decodeStockBars(entry) {
  const fail=()=>{throw new Error('日线数据不完整，请刷新后重试。')};
  if(!entry || ![0,1,2].includes(entry[0]) || !entry[1])fail();
  const raw=atob(entry[1]), bars=[];
  let cursor=0, day=0, priorClose=0;
  function uint(){
    let value=0, base=1;
    for(;;){
      if(cursor>=raw.length || !Number.isSafeInteger(base))fail();
      const byte=raw.charCodeAt(cursor++);
      value+=(byte&127)*base;
      if(byte<128)return value;
      base*=128;
    }
  }
  function price(){
    const n=uint();
    return priorClose+(n%2 ? -(n+1)/2 : n/2);
  }
  while(cursor<raw.length){
    const interval=uint(), o=price(), c=price(), h=price(), l=price(), v=uint();
    day+=interval;
    if(!interval || day>100000 || l<=0 || l>Math.min(o,c) || h<Math.max(o,c) || !v)fail();
    bars.push([new Date(day*86400000).toISOString().slice(0,10),o/1000,c/1000,h/1000,l/1000,v]);
    priorClose=c;
  }
  return {kind:['未标复权','前复权','不复权'][entry[0]],bars};
}

async function fetchStockBars(sym,pack){
  if(!/^(sh|sz)[0-9]{6}$/.test(sym) || !/^[a-f0-9]{64}$/.test(pack)){
    throw new Error('该股票暂无日线数据。');
  }
  let task=stockBarRequests.get(pack);
  if(!task){
    task=loadStockPack(pack);
    stockBarRequests.set(pack,task);
  }
  try{
    const batch=await task;
    return decodeStockBars(batch[sym]);
  }catch(error){
    // 超时、离线或包损坏后，下一次选中该股票重新加载，不沿用失败的请求。
    if(stockBarRequests.get(pack)===task)stockBarRequests.delete(pack);
    throw error;
  }
}

// 只保存前一交易日结束时的状态。盘中每次以新的累计量和 OHLC 单独重算当日信号。
const LiveGG=(()=>{
  const scales=[3,7,13,27];
  const priceUnit=v=>Math.round(v*1000); // 腾讯前复权日线保留三位小数。
  function prepare(bars,day){
    if(!Array.isArray(bars)||!day)return null;
    let n=bars.length;
    while(n&&bars[n-1][0]>=day)n--;
    if(n<27)return null;
    const prices=Array(n);
    let last='';
    for(let i=0;i<n;i++){
      const [d,o,c,h,l,volume]=bars[i];
      if(!d||d<=last||d>=day||!(l>0&&l<=Math.min(o,c)&&Math.max(o,c)<=h))return null;
      prices[i]={d,o:+o,c:+c,h:+h,l:+l,volume:+volume};
      last=d;
    }
    const seq=compute(prices),side=seq[n-1].side;
    let pending=null;
    if(side===1){
      for(let i=n-1;i>=0;i--){
        const row=seq[i];
        if(row.gg||row.signal==='S')break;
        if(row.signal==='G'){
          pending=[row.d,row.c,n-i];
          break;
        }
      }
    }
    let sum=0;
    for(let i=n-5;i<n;i++){
      if(!(prices[i].volume>0))return null;
      sum+=prices[i].volume;
    }
    const sums=scales.map(len=>{
      let total=0;
      for(let i=n-len+1;i<n;i++)total+=prices[i].c;
      return total;
    });
    const prev=prices[n-1],window=prices.slice(-20);
    const midpoint2=priceUnit(Math.max(...window.map(r=>r.h)))+priceUnit(Math.min(...window.map(r=>r.l)));
    // 使用普通数组可跨 Worker 传输，也可在构建时预先计算并序列化。
    return {day,n,side,pending,avg5:sum/5,sums,prev:[prev.o,prev.c,prev.h,prev.l],
      midpoint2,line:window.slice(1).map(r=>[r.d,r.c])};
  }
  function evaluate(state,q){
    if(!state||!q||q.d!==state.day||!q.sym||!q.name)return null;
    const {sym,d,o,c,h,l}=q, {side,pending,avg5}=state;
    if(!(l>0&&l<=Math.min(o,c)&&Math.max(o,c)<=h&&Number.isFinite(h)))return null;
    if(side!==-1&&!pending)return null;
    const volume=q.v/(sym.startsWith('sh68')?1:100);
    if(!(volume>avg5&&Number.isFinite(volume)))return null;
    const [po,p,ph,pl]=state.prev;
    const low=Math.min(c,o)/l-1,high=h/Math.max(c,o)-1,body=c/o-1;
    const active=120*Math.max(low+high,c/p-1,body+low,body+high,low,high,o/p-1);
    if(!(active>3+1e-9))return null;
    // 与核心 compute 的单根规则一致。上一轮已确认的 GG 不会反复提示。
    let avg=0;
    for(let j=0;j<scales.length;j++)avg+=(state.sums[j]+c)/scales[j]/4;
    const val=(6*c+2*o+h+l)/10,e=1e-9,u=c>o+e,b=c<o-e,f=!u&&!b;
    const holdUp=b||(u&&p<po-e&&c<po-e)||(u&&(c<0.99*ph-e||(c<ph-e&&c<1.016*p-e)))||(!b&&h-c>=c-o-e&&c<1.02*p-e)||(f&&h-c>=c-l-e&&c<1.05*p-e);
    const holdDown=(u&&c>0.94*p+e)||(b&&c>pl+e)||(!u&&c-l>=o-c-e&&c>0.98*p+e)||(f&&c-l>=h-c-e&&c>0.95*p+e);
    const next=val>avg+e&&!holdUp?1:val<avg-e&&!holdDown?-1:side;
    if(next!==1)return null;
    const [g,gclose,age]=pending||[d,c,0];
    const ratio=volume/avg5;
    const zone=2*priceUnit(c)<=state.midpoint2?'下半区':2*priceUnit(p)<=state.midpoint2?'刚过中点':'上半区';
    const range=priceUnit(h)-priceUnit(l);
    const strength=range?(priceUnit(c)-priceUnit(l))/range:null;
    // Python 原榜保留一位小数时取偶数。二进制精确落在 .25 时向下取，.75 仍向上取。
    const percent=strength*100;
    const strengthText=strength===null?'—':(percent%1===.25?Math.floor(percent)+'.2':percent.toFixed(1))+'%';
    const conditions=[ratio>=2&&ratio<3,active>3,Number.isFinite(q.turn)&&q.turn>=0&&q.turn<10];
    const bars=state.line.map(([date,close])=>[date,null,close]);
    bars.push([d,null,c]);
    return {sym,name:q.name,code:sym.slice(2),
      market:sym.startsWith('sh68')?'科创板':sym.startsWith('sz30')?'创业板':sym.startsWith('sh')?'沪市主板':'深市主板',
      close:c,pct:q.pct,turn:q.turn,amount:q.amount/1e8,upper:q.upper,
      vol:volume,st:/ST|退/.test(q.name),isLimit:q.upper>0&&c===q.upper,
      n:state.n+1,latest:d,avg5,volume,ratio,active,g,age,sig:age?'':'G',gg:true,first:d,
      reason:age?'此前G今确认':'当日G确认',gclose,fromg:(c/gclose-1)*100,
      zone,strength,strengthText,conditions,primary:conditions.every(Boolean),bars};
  }
  function rank(hits){
    hits.sort((a,b)=>{
      for(let i=0;i<3;i++){
        if(a.conditions[i]!==b.conditions[i])return a.conditions[i]?-1:1;
      }
      return Number(a.zone==='上半区')-Number(b.zone==='上半区')
        ||(b.strength??-1)-(a.strength??-1)
        ||(a.sym===b.sym?0:a.sym<b.sym?-1:1);
    });
    hits.forEach((row,i)=>row.rank=i+1);
    return hits;
  }
  return {prepare,evaluate,rank};
})();

// 与阳包阴小窗 1.3.1 规则对齐。历史仅用截至上个交易日的不复权日线，成交量统一为股。
const LiveY=(()=>{
  const sum=xs=>xs.reduce((a,b)=>a+b,0);
  // 小窗用 Python 的 round，整数恰好落在两档中间时取偶数。
  function round(value,digits=1){
    if(value==null)return null;
    const units=2**digits;
    if(Number.isInteger(value*units*2)&&!Number.isInteger(value*units)){
      const n=value*10**digits,lo=Math.floor(n);
      return (lo+Math.abs(lo%2))/10**digits;
    }
    return Number(value.toFixed(digits));
  }
  function share(hm){
    const t=Number(hm.slice(0,2))*60+Number(hm.slice(3,5));
    const elapsed=t<=690?t-570:t<=780?120:Math.min(240,t-660);
    return Math.max(.03,elapsed/240);
  }

  // 10、20、7 MACD。日线保留 EMA 快慢线和 DEA，最新报价每轮只追加一次。
  const fast=2/11,slow=2/21;
  function step([f,s,dea],c){
    f=fast*c+(1-fast)*f;
    s=slow*c+(1-slow)*s;
    return [f,s,.25*(f-s)+.75*dea];
  }
  function ema(closes){
    let state=[closes[0],closes[0],0];
    for(let i=1;i<closes.length;i++)state=step(state,closes[i]);
    return state;
  }
  const below=([f,s,dea])=>f-s<dea;
  function prepare(bars){
    if(!bars?.length)return null;
    const [yd,yo,yc,,,yv]=bars.at(-1);
    if(!(yc>0&&yo>yc))return null;
    const prior=bars.slice(-130),n=prior.length,closes=prior.map(b=>b[2]);
    const total=count=>sum(closes.slice(-count));
    const avg5=n>=5?sum(prior.slice(-5).map(b=>b[5]))/5:null;
    const w=prior.slice(-20);
    const amp=n>=21?sum(w.map(b=>(b[3]-b[4])/b[2]*100))/20:null;
    const high=Math.max(...w.map(b=>b[3]));
    const fall=n>=20&&(high-yc)/high>=.05&&yc<=Math.min(...closes.slice(-5))&&
      w.slice(-3).every(b=>b[3]<high);
    // 离 20 日线的排序用原值，强反弹则按小窗以厘为单位比较。
    const s19=n>=19?total(19):null;
    const milli19=n>=19?sum(closes.slice(-19).map(c=>Math.round(c*1000))):null;
    const s29=n>=35?total(29):null,old30=n>=35?sum(closes.slice(-34,-4)):null;
    const ma=[5,10,20,30].map(d=>total(d)/d);
    const glued=n>=35&&(Math.max(...ma)/Math.min(...ma)-1)*100<=5;
    const daily=n>=26?ema(closes):null;
    // 零轴下额外限制总长 130 根，包含当天。
    const zero=fall&&n===130?ema(closes.slice(1)):null;
    return [yd,yo,yc,yv,avg5,amp,fall,s19,milli19,s29,old30,glued,daily,zero];
  }

  // 只用已经收完且时间匹配的 5 分钟 K 线，不复用旧日或上一根的标签。
  const slots=Array.from({length:48},(_,i)=>{
    const m=(i<24?575:665)+5*i;
    return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  });
  const slotSet=new Set(slots);
  function flags(bars,day,tm){
    if(!bars?.length)return null;
    const count=slots.filter(t=>t<=tm).length;
    if(!count)return null;
    const target=day+' '+slots[count-1];
    const prices=[];
    let today=0,last='';
    for(const [time,close] of bars){
      const stamp=time.slice(0,16),hm=stamp.slice(11);
      if(!slotSet.has(hm)||stamp>target)continue;
      if(stamp<=last||!Number.isFinite(+close)||+close<=0)return null;
      if(stamp.startsWith(day)&&hm!==slots[today++])return null;
      prices.push(+close);
      last=stamp;
    }
    const n=prices.length;
    if(last!==target||today!==count||n<60)return null;
    const under=below(ema(prices.slice(-240)));
    if(n<270)return {under,above:false,cross:false};
    const sums=[0];
    for(const c of prices)sums.push(sums.at(-1)+Math.round(c*1000));
    const above=Math.round(prices.at(-1)*1000)*270>sums[n]-sums[n-270];
    function crossed(period){
      const gap=i=>(sums[i]-sums[i-period])*(60/period)-(sums[i]-sums[i-60]);
      for(let i=n-today;i<n;i++)if(gap(i)<=0&&gap(i+1)>0)return true;
      return false;
    }
    return {under,above,cross:above&&crossed(5)&&crossed(10)};
  }

  // 小窗「过今高」排序模型，与页面各组的冲高 2% 历史胜率分开。
  const distance=[.082,.346,.728,1.23,1.927,3.094,5.204];
  const market=[-1.589,-.068,.733,1.859];
  const table=[[74.4,76.5,76.7,78.4],[72.4,69.2,70.9,77.1],[61.8,60,58.9,74],
    [58.3,52,43.4,66.5],[48.3,40.6,33.4,55.9],[36.3,34.3,25.7,39.4],[23.3,22.9,19.1,20.5]];
  const overX=[.15,.55,1.15,2,3.2,5];
  const overRows=[[77,71,56,42,31,15],[82,78,65,53,40,20],[79,83,70,57,48,27],[87,86,78,65,48,33]];
  function bracket(xs,x){
    if(x<=xs[0])return [0,0,0];
    for(let j=1;j<xs.length;j++)if(x<xs[j])return [j-1,j,(x-xs[j-1])/(xs[j]-xs[j-1])];
    return [xs.length-1,xs.length-1,0];
  }
  function probability(off,mk,chg){
    const [i,k,t]=bracket(distance,off),[j,l,u]=bracket(market,mk);
    const p=(table[i][j]*(1-t)+table[k][j]*t)*(1-u)+(table[i][l]*(1-t)+table[k][l]*t)*u;
    const w=off<=.5?1:Math.max(0,(1-off)/.5);
    return round(p+Math.max(-3,Math.min(5,(chg-3)*1.5))*w);
  }
  function scored(off,chg,to,amp,projected){
    const h2=42+(to>=5?3.5:0)+(chg>=7?6.5:0)+(amp>=7?9:0)+(projected!=null&&projected<1.6?9:0);
    const row=overRows[h2<48?0:h2<56?1:h2<63?2:3];
    const [i,j]=bracket(overX,off);
    const over=i===j?row[i]:row[i]+(row[j]-row[i])*(off-overX[i])/(overX[j]-overX[i]);
    return round(off<2?Math.max(over,h2):Math.min(over,h2));
  }

  const labels=[['resonance','共振'],['rebound','强反弹'],['star','强化星标'],['hot','高冲高'],
    ['zd','止跌'],['zero_axis','零轴下强信号'],['ma_cross','5分均线上穿'],['hi_to','换手过高']];
  function evaluate(sym,state,q,minuteBars,mk,scale){
    const [yd,yo,yc,yv,avg5,amp,fall,s19,milli19,s29,old30,glued,daily,zero]=state;
    const {name,d,o,h,c,v}=q,code=sym.slice(2),cyb=/^30[012]/.test(code);
    if(yd>=d||!(o>0&&c>o&&c>yo&&h>=c))return null;
    const chg=(c/yc-1)*100;
    if(chg>=(cyb?19.5:9.5))return null;
    const off=(h-c)/h*100;
    const actualTo=q.floatShares>0?v/q.floatShares*100:Number.isFinite(q.turn)?q.turn:null;
    const to=actualTo==null?null:actualTo/scale;
    const cap=q.floatShares>0?round(q.floatShares*c/1e8):null;
    const factor=avg5>0?v/avg5:null;
    const estimatedFactor=avg5>0?v/scale/avg5:null;
    const hot=chg>=7&&amp>=7&&estimatedFactor!=null&&estimatedFactor<1.6;
    const zd=fall&&off<.5&&yv>0&&v/yv>=1.2;
    const star_candidate=chg>=5&&to>=5&&off<.5&&amp>=7;
    const rebound_candidate=hot&&milli19!=null&&Math.round(c*1000)*19<milli19;
    const d20=s19==null?null:round((c/((s19+c)/20)-1)*100);
    const slope=old30?( (s29+c)/30/(old30/30)-1 )*100:null;
    const ma30=slope==null?'—':slope>1?'向上':slope< -1?'向下':glued?'走平·粘合':'走平';
    const m=flags(minuteBars,d,q.t.slice(0,5));
    const macd_d=!!daily&&below(step(daily,c)),macd_5m=!!m?.under;
    const macd_dn=macd_d&&macd_5m;
    const macdLabel=!m?'5分待核':macd_dn?'双MACD下':macd_d?'日MACD下':macd_5m?'5分MACD下':'—';
    const ma_cross=zd&&hot&&!!m?.cross;
    let zero_axis=false;
    if(zd&&hot&&m?.above&&daily){
      const [f,s,dea]=step(zero||daily,c);
      zero_axis=dea<f-s&&f-s<0;
    }
    const y={sym,code,name,cyb,price:c,chg:round(chg,2),off:round(off,2),to:round(to),amp:round(amp),
      ma30,cap,d20,yd,yo,yc,op:o,actualTo,factor,estimatedFactor,star_candidate,rebound_candidate,
      hot,zd,hi_to:round(to)>=20,bigvol:false,macd_d,macd_5m,macd_dn,macd:macd_d||macd_5m,macdLabel,
      zero_axis,ma_cross,resonance:zero_axis&&ma_cross,star:star_candidate&&macd_5m,
      rebound:rebound_candidate&&macd_5m,pending:!m,new:false,
      hitPrice:(Math.ceil(Math.round(c*1000)*102/1000)/100).toFixed(2)};
    y.p=y.chg>=5?scored(y.off,y.chg,y.to,y.amp,estimatedFactor):probability(off,mk,chg);
    y.badges=labels.filter(([k])=>y[k]).map(([,label])=>label);
    return y;
  }

  function rank(rows){
    rows.sort((a,b)=>b.p-a.p||b.chg-a.chg);
    const stars=rows.filter(r=>r.star),scores=new Map(stars.map(r=>[r,0]));
    for(const key of ['d20','to','cap']){
      stars.slice().sort((a,b)=>(a[key]??Infinity)-(b[key]??Infinity)).forEach((r,i)=>scores.set(r,scores.get(r)+i));
    }
    stars.sort((a,b)=>scores.get(a)-scores.get(b)).forEach((r,i)=>r.rk=i+1);
    rows.sort((a,b)=>b.resonance-a.resonance||b.rebound-a.rebound||b.star-a.star||(a.rk||0)-(b.rk||0));
    const size=Math.max(80,rows.filter(r=>r.resonance||r.rebound||r.star).length);
    rows.forEach((r,i)=>{r.rank=i+1;r.orig=i<size});
    return rows;
  }
  function scan(states,quotes,minutes={}){
    // 全池均值包含昨收阳线的股票，排除科创、ST、退市标记和无交易股票。
    const pool=Object.keys(quotes).filter(sym=>{
      const q=quotes[sym];
      return /^(sh60|sz00|sz30)\d{4}$/.test(sym)&&q?.name&&!/ST|退/i.test(q.name)&&q.d&&q.t;
    }).sort();
    let day='',tm='';
    for(const sym of pool){
      const q=quotes[sym];
      if(q.d>day){day=q.d;tm=q.t}
      else if(q.d===day&&q.t>tm)tm=q.t;
    }
    const live=pool.filter(sym=>{
      const q=quotes[sym];
      return q.d===day&&q.v>0&&q.c>0&&q.pre>0;
    });
    if(!live.length)return [];
    const scale=share(tm),mk=sum(live.map(sym=>quotes[sym].c/quotes[sym].pre-1))/live.length*100;
    const rows=[];
    for(const sym of live){
      if(!states[sym])continue;
      const row=evaluate(sym,states[sym],quotes[sym],minutes[sym],mk,scale);
      if(row)rows.push(row);
    }
    return rank(rows);
  }
  return {prepare,scan};
})();

// 只请求公开行情数据，不执行行情源返回的脚本。时间一律取行情中的北京时间。
const LiveFeed=(()=>{
  const base='https://ifzq.gtimg.cn/appstock/app/';
  const validSym=s=>typeof s==='string'&&/^(sh|sz)[0-9]{6}$/.test(s);
  const num=v=>{
    if(typeof v!=='number'&&(typeof v!=='string'||!/^-?\d+(?:\.\d+)?$/.test(v)))return null;
    const n=Number(v);
    return Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER?n:null;
  };
  const positive=v=>num(v)>0?Number(v):null;
  const dateOK=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&
    Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  function stamp(s){
    if(!/^\d{14}$/.test(s))return null;
    const d=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8);
    if(!dateOK(d)||+s.slice(8,10)>23||+s.slice(10,12)>59||+s.slice(12)>59)return null;
    return {d,t:s.slice(8,10)+':'+s.slice(10,12)+':'+s.slice(12)};
  }
  const validOHLC=(o,c,h,l)=>l>0&&l<=Math.min(o,c)&&Math.max(o,c)<=h;
  async function request(url,quotes=false,timeout=6500){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const res=await fetch(url,{cache:'no-store',credentials:'omit',signal:controller.signal});
      if(!res.ok)throw Error('行情接口返回 '+res.status);
      if(quotes)return new TextDecoder('gb18030').decode(await res.arrayBuffer());
      return await res.json();
    }finally{clearTimeout(timer)}
  }
  function parse(text){
    const result={};
    const re=/v_((?:sh|sz)\d{6})="([^"\r\n]+)"/g;
    for(const [,sym,line] of text.matchAll(re)){
      const a=line.split('~'),time=stamp(a[30]||'');
      if(!time||a[2]!==sym.slice(2))continue;
      const name=a[1].normalize('NFKC').replace(/\s+/g,'');
      if(!/^[\u3400-\u9fffA-Za-z0-9*()+.-]{1,32}$/.test(name))continue;
      const [o,c,h,l,pre,volume]=[5,3,33,34,4,6].map(i=>num(a[i]));
      if([o,c,h,l,pre,volume].some(n=>n===null||n<0)||!(pre>0))continue;
      if(volume>0&&!validOHLC(o,c,h,l))continue;
      // 腾讯科创股量为股，其余股票为手。停牌时保留零量，供前端标记。
      const v=Math.round(volume*(sym.startsWith('sh68')?1:100));
      const floatShares=positive(a[72]);
      const turn=num(a[38])??(floatShares?v*100/floatShares:null);
      const amount=num((a[35]||'').split('/')[2])??(num(a[37])===null?null:num(a[37])*10000);
      const pct=num(a[32])??Math.round((c/pre-1)*10000)/100;
      if(!Number.isSafeInteger(v)||turn<0||amount<0)continue;
      result[sym]={sym,name,...time,o,h,l,c,pre,v,turn,floatShares,amount,
        upper:positive(a[47]),lower:positive(a[48]),pct};
    }
    return result;
  }
  // 每批仅重试缺失的代码。部分成功时保留真实覆盖范围，完全失败由调用方处理。
  async function quotes(syms,onProgress){
    const keys=[...new Set(syms)],result={};
    if(!keys.every(validSym))throw Error('沪深证券代码无效');
    const limit=240,deadline=Date.now()+24000;
    let next=0,done=0;
    async function worker(){
      while(next<keys.length&&Date.now()<deadline){
        const batch=keys.slice(next,next+limit);
        next+=limit;
        let pending=batch;
        for(let attempt=0;attempt<3&&pending.length;attempt++){
          if(attempt)await new Promise(resolve=>setTimeout(resolve,attempt*300));
          const left=deadline-Date.now();
          if(left<=0)break;
          try{
            const rows=parse(await request('https://qt.gtimg.cn/q='+pending.join(','),true,Math.min(left,5000)));
            pending=pending.filter(s=>{
              if(!rows[s])return true;
              result[s]=rows[s];return false;
            });
          }catch{ /* 网络错误或超时，只重试本批 */ }
        }
        done+=batch.length;
        if(onProgress)onProgress(done,keys.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(4,Math.ceil(keys.length/limit))},worker));
    if(keys.length&&!Object.keys(result).length)throw Error('无法获取腾讯行情，请稍后重试');
    return result;
  }
  async function days(sym,adjusted=true){
    if(!validSym(sym))throw Error('沪深证券代码无效');
    const path=adjusted?'fqkline/get?param='+sym+',day,,,320,qfq':'kline/kline?param='+sym+',day,,,320';
    const raw=(await request(base+path)).data?.[sym];
    const qfq=adjusted&&raw?.qfqday?.length,source=qfq?raw.qfqday:raw?.day;
    if(!Array.isArray(source)||!source.length||raw.qt?.[sym]&&raw.qt[sym][2]!==sym.slice(2))throw Error('日线代码或数据缺失');
    let prev='';
    const bars=source.map(row=>{
      const d=row[0],[o,c,h,l,v]=row.slice(1,6).map(num);
      if(!dateOK(d)||d<=prev||!validOHLC(o,c,h,l)||v==null||v<0)throw Error('日线日期或量价无效');
      prev=d;
      return [d,o,c,h,l,v];
    });
    return {kind:qfq?'前复权':adjusted?'未标复权':'不复权',bars};
  }
  // 末根 5 分钟线可能仍在形成，保留其原始结束时刻，由策略决定是否使用。
  async function minutes(sym){
    if(!validSym(sym))throw Error('沪深证券代码无效');
    for(const tencent of [true,false]){
      try{
        const url=tencent?base+'kline/mkline?param='+sym+',m5,,320':
          'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid='+(sym.startsWith('sh')?'1.':'0.')+sym.slice(2)+
          '&klt=5&fqt=0&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&end=20500000&lmt=320';
        const {data:raw}=await request(url);
        if(!tencent&&(raw?.code!==sym.slice(2)||Number(raw.market)!==Number(sym.startsWith('sh'))))throw Error('证券代码不符');
        const source=tencent?raw?.[sym]?.m5:raw.klines;
        if(!Array.isArray(source)||!source.length)throw Error('五分钟线缺失');
        let prev='';
        return source.map(row=>{
          const [s,,price]=tencent?row:row.split(',');
          const time=stamp(s.replace(/[- :]/g,'')+'00'),close=positive(price);
          if(!time||!close)throw Error('五分钟线日期或价格无效');
          const key=time.d+' '+time.t.slice(0,5);
          if(key<=prev)throw Error('五分钟线顺序无效');
          prev=key;
          return [key,close];
        });
      }catch(e){
        if(!tencent)throw Error('五分钟线暂不可用');
      }
    }
  }
  return {quotes,days,minutes,parse};
})();

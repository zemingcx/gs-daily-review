// 从网站仓库根运行 node live/roll.cjs <归档路径> [--initial]
// --initial 只用本地材料。每日更新先比对指数交易日，再提交完整收盘数据。
'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const instruments=['sh000001','sz399006','sh000688'];
const stockCode=/^(?:sh|sz)\d{6}$/;
const dateCode=/^20\d\d-\d\d-\d\d$/;
const unit=sym=>sym.startsWith('sh68')?1:100;
const count=obj=>Object.keys(obj).length;
function logic(){
  // 与浏览器复用同一组本地算法。外部行情和图包只按数据读取。
  return new Function(read('live/logic.js')+'\nreturn {LiveGG,LiveY,LiveFeed,decodeStockBars}')();
}
function baseData({decodeStockBars}){
  const html=read('plaza.html');
  function jsonScript(id){
    const tag='<script id="'+id+'" type="application/json">';
    const begin=html.indexOf(tag),end=html.indexOf('</script>',begin);
    assert(begin>=0&&end>begin,'未找到 '+id+' 快照');
    return JSON.parse(html.slice(begin+tag.length,end));
  }
  const directory=jsonScript('stocks'),embedded=jsonScript('daily'),date=directory.date;
  assert(dateCode.test(date));
  const g={};
  for(const [sym,item] of Object.entries(embedded)){
    assert(stockCode.test(sym)&&item.bars?.length>0);
    g[sym]=item.bars;
  }
  for(const key of directory.packs){
    assert(/^[a-f0-9]{64}$/.test(key));
    const code=read('bars/'+key+'.js');
    assert.equal(createHash('sha256').update(code).digest('hex'),key,'图包摘要不符');
    const marker='document.currentScript.stockBars=';
    assert(code.startsWith(marker)&&code.trimEnd().endsWith(';'));
    const payload=JSON.parse(code.slice(marker.length,code.lastIndexOf(';')));
    for(const [sym,entry] of Object.entries(payload)){
      assert(stockCode.test(sym)&&!g[sym]);
      g[sym]=decodeStockBars(entry).bars;
    }
  }
  assert.equal(count(g),directory.rows.length,'沪深名录数量不符');
  for(const [sym,,,price] of directory.rows){
    const last=g[sym]?.at(-1);
    assert(last&&last[0]<=date&&(price==null||(last[0]===date&&last[2]===price)),sym+' 初始收盘不符');
  }
  const y=JSON.parse(zlib.gunzipSync(fs.readFileSync('live/yang.json.gz')));
  assert(count(y)>0,'缺少阳包阴历史');
  for(const [sym,bars] of Object.entries(y)){
    assert(g[sym]&&Array.isArray(bars)&&(!bars.length||bars.at(-1)[0]<=date),sym+' 阳包阴历史日期异常');
  }
  const indices=JSON.parse(read('live/indices.json'));
  for(const key of instruments){
    assert(indices[key]?.length>=25&&indices[key].at(-1)[0]===date,key+' 指数基线缺失');
  }
  return {date,g,y,indices};
}
function makeSeed(data,{LiveGG,LiveY}){
  const {date,indices}=data,g={},y={};
  for(const [sym,bars] of Object.entries(data.g)){
    const state=LiveGG.prepare(bars,'9999-12-31');
    if(state)g[sym]=state;
    else assert(bars.length<27,sym+' GG 历史准备失败');
  }
  for(const [sym,bars] of Object.entries(data.y)){
    const state=LiveY.prepare(bars);
    if(state)y[sym]=state;
  }
  return {date,g,y,indices};
}
function saveJSON(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(temporary,JSON.stringify(value));
  fs.renameSync(temporary,file);
}
function saveSeed(dir,data,api){
  const seed=makeSeed(data,api);
  saveJSON(path.join(dir,data.date+'.json'),seed);
  console.log(data.date,'GG 有效基线',count(seed.g),'阳包阴昨日阴线',count(seed.y));
}

// 北京时间，不依赖 Actions runner 的本地时区。
function clock(){
  const cn=new Date(Date.now()+8*3600e3).toISOString();
  return {day:cn.slice(0,10),time:cn.slice(11,19)};
}
function validBar(row){
  if(!Array.isArray(row)||row.length!==6||!dateCode.test(row[0]))return false;
  const [,o,c,h,l,v]=row;
  return row.slice(1).every(Number.isFinite)&&l>0&&l<=Math.min(o,c)&&Math.max(o,c)<=h&&v>0;
}
function confirmed(q,date){
  if(!q||q.d!==date||!q.t||q.t<'15:00:00'||!(q.pre>0))return false;
  if(q.v===0)return q.o===0&&q.h===0&&q.l===0&&q.c===q.pre;
  return validBar([date,q.o,q.c,q.h,q.l,q.v]);
}
const seedPath=(dir,d)=>path.join(dir,d+'.json');
const deltaPath=(dir,d)=>path.join(dir,'delta',d+'.json');
function loadDates(dir){
  if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir).filter(f=>/^20\d\d-\d\d-\d\d\.json$/.test(f)).sort().map(f=>f.slice(0,-5));
}
// 增量中的成交量一律为股。停牌以 null 表示，保持末根实际交易日，不造平盘 K 线。
function apply(data,delta){
  const {date,previous,prices,adjusted,indices}=delta;
  assert(dateCode.test(date)&&previous===data.date&&date>previous,'收盘增量日期不连续 '+date);
  const symbols=Object.keys(data.g);
  assert.equal(count(prices),symbols.length,date+' 股票数量不符');
  for(const sym of symbols){
    const row=prices[sym];
    if(row===null)continue;
    assert(Array.isArray(row)&&validBar([date,...row]),date+' 价格或成交量缺失 '+sym);
    const [o,c,h,l,v]=row;
    if(adjusted[sym]){
      const bars=adjusted[sym];
      assert(bars.length&&bars.every((b,i)=>validBar(b)&&(!i||b[0]>bars[i-1][0]))&&
        bars.at(-1)[0]===date&&bars.at(-1)[2]===c,sym+' 前复权价格不符');
      data.g[sym]=bars.slice(-321);
    }else{
      data.g[sym].push([date,o,c,h,l,v/unit(sym)]);
      if(data.g[sym].length>321)data.g[sym].shift();
    }
    if(data.y[sym]){
      data.y[sym].push([date,o,c,h,l,v]);
      if(data.y[sym].length>130)data.y[sym].shift();
    }
  }
  for(const sym of instruments){
    assert(Number.isFinite(indices[sym])&&indices[sym]>0,date+' 指数收盘缺失 '+sym);
    data.indices[sym].push([date,indices[sym]]);
    if(data.indices[sym].length>320)data.indices[sym].shift();
  }
  data.date=date;
}
async function runPool(symbols,fn){
  let next=0;
  async function worker(){
    while(next<symbols.length){
      const sym=symbols[next++];
      await fn(sym);
      if(next<symbols.length)await new Promise(done=>setTimeout(done,200));
    }
  }
  await Promise.all(Array.from({length:Math.min(4,symbols.length)},worker));
}
async function collect(data,feed,dates,indices,quotes,backfill){
  const target=dates.at(-1),symbols=Object.keys(data.g);
  const pending=dates.map((date,i)=>({
    date,previous:dates[i-1]||data.date,prices:{},adjusted:{},
    indices:Object.fromEntries(instruments.map(sym=>[sym,indices[sym].get(date)]))
  }));
  const refresh=[];
  for(const sym of symbols){
    const q=quotes[sym],previous=data.g[sym].at(-1);
    pending.at(-1).prices[sym]=q.v>0?[q.o,q.c,q.h,q.l,q.v]:null;
    // 除息日的昨收可能与原快照不同。只忽略按分显示造成的微小舍入差。
    if(backfill||(q.v>0&&Math.abs(q.pre-previous[2])>.0051))refresh.push(sym);
  }
  await runPool(refresh,async sym=>{
    const q=quotes[sym],anchor=data.g[sym].at(-1);
    const {bars,kind}=await feed.days(sym,true);
    const last=bars.at(-1);
    assert(last&&last[0]<=target&&(q.v?last[0]===target&&last[2]===q.c:last[2]===q.pre),
      sym+' 日线与收盘行情不符');
    const prior=bars.find(b=>b[0]===anchor[0]);
    assert(prior,sym+' 日线未覆盖上次收盘，不能核对归档');
    const changed=Math.abs(prior[2]-anchor[2])>.0051;
    if(!backfill){
      assert(kind==='前复权'&&changed&&Math.abs(prior[2]-q.pre)<=.0051,sym+' 除权日线尚未核实');
      pending[0].adjusted[sym]=bars;
      return;
    }
    // 仅手工补档时按代码查历史。无除权时，缺口内的前复权价格与原价相同。
    // 若有除权，另取不复权序列保障阳包阴，GG 仅在除权发生后才使用新复权价。
    const raw=changed?(await feed.days(sym,false)).bars:bars;
    if(changed)assert(kind==='前复权',sym+' 缺少前复权历史');
    const anchorAt=raw.findIndex(b=>b[0]===anchor[0]);
    assert(anchorAt>=0&&Math.abs(raw[anchorAt][2]-anchor[2])<=.0051,sym+' 原始价格未覆盖上次收盘');
    const active=raw.slice(anchorAt+1);
    assert(active.every(b=>dates.includes(b[0])&&validBar(b)),sym+' 补档日期与上证指数不符');
    const byDate=new Map(active.map(b=>[b[0],b]));
    const final=byDate.get(target);
    assert(q.v?final&&final[2]===q.c:!final,sym+' 补档行情与末日不符');
    let rebase=changed;
    for(const delta of pending){
      const bar=byDate.get(delta.date);
      if(delta.date!==target)delta.prices[sym]=bar?[...bar.slice(1,5),bar[5]*unit(sym)]:null;
      if(!bar||!rebase)continue;
      const upto=bars.filter(b=>b[0]<=delta.date);
      const adjusted=upto.at(-1);
      assert(adjusted?.[0]===delta.date,sym+' 除权日线缺失');
      if(adjusted[2]===bar[2]){
        delta.adjusted[sym]=upto;
        rebase=false;
      }else{
        assert(Math.abs((adjusted[2]-bar[2])-(prior[2]-anchor[2]))<=.0051,sym+' 补档区间含多次除权，需另核');
      }
    }
    assert(!rebase,sym+' 复权价格未能还原');
  });
  return pending;
}
async function roll(dir,data,api,now=clock(),allowBackfill=false){
  const initial=data.date;
  if(!fs.existsSync(seedPath(dir,initial)))saveSeed(dir,data,api);
  const history=loadDates(path.join(dir,'delta'));
  const seeds=loadDates(dir).filter(d=>d>initial);
  assert.deepEqual(seeds,history,'归档基线与日增量不配对');
  for(const day of history){
    const delta=JSON.parse(read(deltaPath(dir,day)));
    assert.equal(delta.date,day);
    apply(data,delta);
  }
  const feed=api.LiveFeed;
  // 排队延迟的任务可能在次日凌晨才运行。盘前只接受已结束的交易日。
  if(data.date===now.day||(now.time>='08:30:00'&&now.time<'15:00:00')){
    console.log('已有当日归档或尚未收盘，保留',data.date);
    return;
  }
  assert(data.date<now.day,'归档日期晚于本机日期');
  const indexPairs=await Promise.all(instruments.map(async sym=>{
    const {bars}=await feed.days(sym,false);
    assert(bars.length&&bars.at(-1)[0]<=now.day,sym+' 最新交易日期无效');
    return [sym,new Map(bars.map(row=>[row[0],row[2]]))];
  }));
  const indices=Object.fromEntries(indexPairs),calendar=[...indices.sh000001.keys()];
  const active=calendar.filter(day=>day>initial&&day<=data.date);
  assert.deepEqual(active,history.filter(d=>d>=calendar[0]),'已有归档与上证交易日有缺口');
  assert(indices.sh000001.has(data.date),'上证日线无法追溯到上一份归档');
  const dates=calendar.filter(d=>d>data.date);
  assert(now.time>='15:00:00'||!dates.includes(now.day),'未收盘，不能将盘中数据写入归档');
  for(const sym of instruments){
    assert.deepEqual([...indices[sym].keys()].filter(d=>d>data.date),dates,sym+' 最新交易日不同步');
  }
  if(!dates.length){
    const check=await feed.quotes(instruments);
    assert(instruments.every(sym=>check[sym]?.d===data.date),'指数日线尚未更新，请稍后重试');
    console.log('无需日切，最近交易日',data.date);
    return;
  }
  assert(dates.length===1||allowBackfill,'交易日缺口 '+dates.slice(0,-1).join(', ')+'，请确认后用 --backfill 补档');
  const target=dates.at(-1),keys=[...instruments,...Object.keys(data.g)];
  const quotes=await feed.quotes(keys);
  const missing=keys.filter(sym=>!confirmed(quotes[sym],target));
  assert(!missing.length,'未确认收盘 '+missing.length+' 只，未更新。示例 '+missing.slice(0,8).join(', '));
  for(const sym of instruments){
    assert(quotes[sym].v>0&&Math.abs(quotes[sym].c-indices[sym].get(target))<.011,sym+' 指数报价与日线不同步');
  }
  const updates=await collect(data,feed,dates,indices,quotes,dates.length>1);
  for(const delta of updates){
    apply(data,delta);
    const seed=makeSeed(data,api);
    saveJSON(deltaPath(dir,delta.date),delta);
    saveJSON(seedPath(dir,delta.date),seed);
    if(delta.date===target){
      saveJSON(path.join(dir,'close.json'),{
        date:target,previous:delta.previous,quotes,adjusted:delta.adjusted
      });
    }
    console.log(delta.date,'已核对收盘',count(delta.prices),'复权替换',count(delta.adjusted),
      '无成交',Object.values(delta.prices).filter(row=>row===null).length);
  }
}
module.exports={logic,baseData,makeSeed,saveSeed,roll};
async function main(){
  const args=process.argv.slice(2),dir=args.find(s=>!s.startsWith('--'));
  assert(dir,'需要指定归档目录');
  const api=logic(),data=baseData(api);
  if(args.includes('--initial')){
    saveSeed(dir,data,api);
    return;
  }
  await roll(dir,data,api,clock(),args.includes('--backfill'));
}
if(require.main===module)main().catch(err=>{console.error(err.message);process.exitCode=1});

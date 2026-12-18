'use strict';

(()=>{
  const directory=JSON.parse($('stocks').textContent);
  const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s·_-]/g,'');
  const stocks=directory.rows.map(([sym,name,aliases,,,pack])=>({
    sym,name,pack,code:sym.slice(2),keys:[name,...aliases.split(' ')].filter(Boolean).map(normalize)
  }));
  $('universe').textContent='沪深 A 股 · '+stocks.length.toLocaleString('zh-CN')+' 只';
  const stockMap=new Map(stocks.map(item=>[item.sym,item]));
  const query=$('stockQuery'), results=$('matches'), hint=$('searchHint'), viewer=$('viewer');
  const historyKey='guanchao.recent.v1';
  let recents=[],choices=[],selected=0,composing=false;
  try{
    const saved=JSON.parse(localStorage.getItem(historyKey));
    if(Array.isArray(saved))recents=saved.filter(sym=>stockMap.has(sym)).slice(0,6);
  }catch{}
  function showRecent(){
    $('recentList').replaceChildren(...recents.map(sym=>{
      const item=stockMap.get(sym),button=document.createElement('button');
      const name=document.createElement('b'),code=document.createElement('span');
      name.textContent=item.name;
      code.textContent=item.code;
      button.append(name,code);
      button.setAttribute('aria-label',item.name+' '+item.code);
      button.onclick=()=>visit(item);
      return button;
    }));
    $('recents').hidden=!recents.length||$('guideGS').hidden;
  }
  function saveRecent(symbols){
    recents=symbols;
    try{localStorage.setItem(historyKey,JSON.stringify(recents))}catch{}
    showRecent();
  }
  $('forget').onclick=()=>saveRecent([]);
  showRecent();
  // 有多条最近记录时优先展示股票列表。手动开合的选择保留在本机。
  try{
    const open=localStorage.getItem('guanchao.guide.open');
    $('guideGS').open=open===null?recents.length<3:open==='1';
    $('guideGS').addEventListener('toggle',()=>{
      try{localStorage.setItem('guanchao.guide.open',$('guideGS').open?'1':'0')}catch{}
    });
  }catch{}

  // 软键盘只改变候选列表的可见高度。焦点变化时不隐藏标题，也不移动页面。
  function fitResults(){
    if(results.hidden)return;
    const vp=window.visualViewport;
    const bottom=vp?vp.offsetTop+vp.height:innerHeight;
    const available=Math.floor(bottom-results.getBoundingClientRect().top-14);
    results.style.maxHeight=Math.max(88,Math.min(420,available))+'px';
  }
  window.visualViewport?.addEventListener('resize',fitResults);
  window.visualViewport?.addEventListener('scroll',fitResults);
  window.addEventListener('resize',fitResults);
  function select(index,scroll){
    if(!choices.length)return;
    results.children[selected]?.setAttribute('aria-selected','false');
    selected=(index+choices.length)%choices.length;
    const row=results.children[selected];
    row.setAttribute('aria-selected','true');
    query.setAttribute('aria-activedescendant',row.id);
    if(scroll){
      const top=row.offsetTop, bottom=top+row.offsetHeight;
      if(top<results.scrollTop)results.scrollTop=top;
      if(bottom>results.scrollTop+results.clientHeight)results.scrollTop=bottom-results.clientHeight;
    }
  }
  function update(allowAuto=false){
    const key=normalize(query.value).replace(/^(\d{6})[.。]?(sh|sz)$/,'$2$1')
      .replace(/^(sh|sz)[.。](\d{6})$/,'$1$2');
    const exact=[],prefix=[],other=[];
    if(key){
      for(const s of stocks){
        if(s.code===key||s.sym===key||s.keys.includes(key))exact.push(s);
        else if([s.code,s.sym,...s.keys].some(k=>k.startsWith(key)))prefix.push(s);
        else if([s.code,...s.keys].some(k=>k.includes(key)))other.push(s);
      }
    }
    choices=[...exact,...prefix,...other].slice(0,30);
    $('clearQuery').hidden=!query.value;
    $('guideGS').hidden=!!key;
    $('recents').hidden=!!key||!recents.length;
    hint.hidden=!key||!!choices.length;
    hint.textContent=hint.hidden?'':'没找到这只沪深股票，试试六位代码';
    results.hidden=!choices.length;
    query.setAttribute('aria-expanded',String(!!choices.length));
    query.removeAttribute('aria-activedescendant');
    results.replaceChildren(...choices.map((s,i)=>{
      const row=document.createElement('div');
      row.id='choice'+i;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.innerHTML='<b></b><small></small><span></span><svg aria-hidden="true"><use href="#chev"/></svg>';
      row.children[0].textContent=s.name;
      row.children[1].textContent=s.sym.startsWith('sh')?'沪':'深';
      row.children[2].textContent=s.code;
      row.onmousedown=e=>e.preventDefault();
      row.onpointermove=e=>{if(e.pointerType==='mouse')select(i,false)};
      row.onclick=()=>visit(s);
      return row;
    }));
    results.scrollTop=0;
    fitResults();
    select(0,false);
    const item=exact[0];
    if(allowAuto&&exact.length===1&&(key===item.code||key===item.sym||
      (key===item.keys[0]&&!prefix.some(s=>s.keys[0].startsWith(key)))))visit(item);
  }
  function clearInput(){
    query.value='';
    update();
  }
  $('clearQuery').onclick=()=>{clearInput();query.focus({preventScroll:true})};
  query.addEventListener('compositionstart',()=>{composing=true});
  query.addEventListener('compositionend',()=>{composing=false;update(true)});
  query.addEventListener('input',e=>{
    if(!composing&&!e.isComposing)update(!e.inputType?.startsWith('delete'));
  });
  $('lookup').onsubmit=e=>{
    e.preventDefault();
    if(composing||viewer.open)return;
    if(choices.length)visit(choices[selected]);
    else query.focus({preventScroll:true});
  };
  document.addEventListener('keydown',e=>{
    if(composing||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||$('history').open)return;
    if(viewer.open){
      if(data.length&&['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();panChart(e.key==='ArrowLeft'?-1:1);
      }
      return;
    }
    if(e.key==='/'&&e.target!==query){e.preventDefault();query.focus({preventScroll:true});return}
    if(e.key==='Escape'){e.preventDefault();clearInput();query.blur();}
    if(e.target===query&&choices.length&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();select(selected+(e.key==='ArrowDown'?1:-1),true);
    }
  });
  document.addEventListener('pointerdown',e=>{
    if(!viewer.open&&!$('stockFinder').contains(e.target)){
      clearInput();query.blur();
    }
  });

  // 每次只请求当前个股。网络不可用时按需打开带日期的站内快照。
  const snapshot=new URLSearchParams(location.search).has('snapshot')||location.protocol==='file:';
  function localSeries(item){
    return fetchStockBars(item.sym,directory.packs[item.pack]);
  }
  // 关闭图表或切换股票时使上一个请求失效，迟到的报价不能覆盖当前图表。
  let active=null,request=0,refresh=0;
  const tradingHours=()=>{
    const bj=new Date(Date.now()+8*3600000), m=bj.getUTCHours()*60+bj.getUTCMinutes();
    return bj.getUTCDay()%6!==0&&((m>=555&&m<=695)||(m>=780&&m<=905));
  };
  function render(item,series,q,archived){
    const sym=item.sym, bars=series.bars.slice(), last=bars.at(-1);
    let note='', intraday=false;
    if(archived)note='历史快照 · 截至 '+last[0];
    else if(q?.sym===sym&&q.d>=last[0]&&q.v>0){
      const same=q.d===last[0],prev=same?bars.at(-2):last,unit=sym.startsWith('sh68')?1:100;
      // 不能用盘中报价覆盖更新的日线，不能跨除权或缺口硬拼昨收。
      if((!prev||Math.abs(prev[2]-q.pre)<=.0051)&&(!same||q.v>=last[5]*unit)&&
          (same||Date.parse(q.d)-Date.parse(last[0])<=3*86400000)){
        if(same)bars.pop();
        bars.push([q.d,q.o,q.c,q.h,q.l,q.v/unit]);
        intraday=q.t<'15:00:00';
        if(intraday)note='盘中信号以收盘为准';
      }else if(q.d!==last[0])note='报价与日线待核对 · 日线截至 '+last[0];
      else if(q.t<'15:00:00')note='盘中日线 · 信号以收盘为准';
    }else if(q?.v===0)note='暂无当日成交 · 日线截至 '+last[0];
    else if(!q||tradingHours())note='仅显示日线 · 截至 '+last[0];
    daily[sym]={name:q?.name||item.name,code:item.code,kind:series.kind,bars,shapeOnly:true};
    liveFrame=intraday?{intraday,date:q.d,quotes:{[sym]:q}}:null;
    $('freshness').hidden=!note;
    $('freshness').textContent=note;
    $('detail').hidden=false;
    $('noStock').hidden=true;
    loadStock(sym,true);
  }
  async function load(item){
    const ticket=++request;
    clearTimeout(refresh);
    const quote=snapshot?null:LiveFeed.quotes([item.sym]).then(rows=>rows[item.sym]).catch(()=>null);
    try{
      if(snapshot){
        const series=await localSeries(item);
        if(ticket===request)render(item,series,null,true);
      }else{
        const series=await LiveFeed.days(item.sym);
        if(ticket!==request)return;
        render(item,series,null,false);
        const q=await quote;
        if(ticket===request&&q)render(item,series,q,false);
      }
    }catch{
      if(ticket!==request)return;
      if(current===item.sym&&data.length){
        $('freshness').textContent='刷新失败 · 保留上次行情';
        $('freshness').hidden=false;
        return;
      }
      if(!snapshot){
        try{
          const local=await localSeries(item);
          if(ticket===request)render(item,local,null,true);
          return;
        }catch{}
      }
      if(ticket!==request)return;
      $('detail').hidden=true;
      $('noStock').hidden=false;
      const retry=document.createElement('button');
      retry.textContent='重新加载';
      retry.onclick=()=>open(item);
      $('noStock').replaceChildren(item.name+' 的日线暂不可用',retry);
    }finally{
      if(!snapshot&&ticket===request&&!document.hidden){
        refresh=setTimeout(()=>load(item),tradingHours()?30000:300000);
      }
    }
  }
  function visit(item){
    if(viewer.open)return;
    history.pushState({stock:item.sym},'','#stock='+item.sym);
    open(item);
  }
  function open(item){
    if($('history').open)$('history').close();
    if(active&&active!==item)delete daily[active.sym];
    active=item;
    query.blur();clearInput();
    saveRecent([item.sym,...recents.filter(sym=>sym!==item.sym)].slice(0,6));
    current='';data=[];liveFrame=null;
    $('kind').textContent='';
    $('detail').hidden=true;
    $('noStock').hidden=false;
    $('noStock').textContent='正在加载 '+item.name+' 日线…';
    document.title=item.name+' '+item.code+' · 观潮 GS 日线';
    if(!viewer.open)viewer.showModal();
    viewer.scrollTop=0;
    $('closeChart').focus({preventScroll:true});
    load(item);
  }
  function close(){
    cancelChartInput();
    ++request;clearTimeout(refresh);
    if(active)delete daily[active.sym];
    active=null;current='';data=[];liveFrame=null;
    if($('history').open)$('history').close();
    if(viewer.open)viewer.close();
    document.title='观潮 · A股选股雷达';
  }
  function leave(){
    close();
    if(history.state?.stock)history.back();
    else history.replaceState(null,'',location.pathname+location.search);
  }
  function sync(){
    const symbol=new URLSearchParams(location.hash.slice(1)).get('stock');
    const item=stockMap.get(symbol);
    if(item&&active!==item)open(item);
    else if(!item&&active)close();
  }
  $('closeChart').onclick=leave;
  viewer.addEventListener('cancel',e=>{e.preventDefault();leave()});
  viewer.addEventListener('click',e=>{
    if(e.target!==viewer)return;
    const r=viewer.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)leave();
  });
  $('history').querySelector('[data-dismiss]').onclick=()=>$('history').close();
  window.addEventListener('hashchange',sync);
  window.addEventListener('popstate',sync);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearTimeout(refresh);
    else if(active&&!snapshot)load(active);
  });
  window.addEventListener('online',()=>{if(active&&!snapshot)load(active)});
  sync();
  if(!active&&query.value){
    update(true);
    if(!active&&$('lookup').dataset.pending&&choices.length)visit(choices[0]);
  }
  delete $('lookup').dataset.pending;
  if(!active&&matchMedia('(pointer:fine) and (min-width:936px) and (min-height:641px)').matches){
    query.focus({preventScroll:true});
  }
})();

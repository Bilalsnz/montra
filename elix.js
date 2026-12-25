(() => {
  "use strict";
  const BASKET = [
    {symbol:"UNSEEN",name:"Unseen",address:"0x6d1523348ad84210ee51d08676618ff5dd2b2819",weight:25},
    {symbol:"LiquidV",name:"LiquidV",address:"0xd12609ddb1cd18280c7c14fb2cb5091cfea37f2d",weight:25},
    {symbol:"YTR",name:"Yutori",address:"0x5ebd8efb0ff0387702365ec0baccda20621f54eb",weight:25},
    {symbol:"CORPUS",name:"Corpus",address:"0xa0d3c65d7de62931c1a0cf62fb9bbdac7af29215",weight:25}
  ];
  const GATES={ageDays:21,depthUsd:15000,volume24hUsd:10000,holders:100,top10Pct:35,traders1h:2};
  const $=id=>document.getElementById(id);
  const number=v=>{if(v===null||v===undefined||v==="")return null;const n=Number(v);return Number.isFinite(n)?n:null;};
  const fmtUsd=v=>number(v)===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(Number(v));
  const fmtNum=(v,d=0)=>number(v)===null?"—":new Intl.NumberFormat("en-US",{maximumFractionDigits:d}).format(Number(v));
  const fmtPrice=v=>number(v)===null?"—":Number(v).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:Number(v)<0.01?8:4});
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function proxyUrl(path){
    const [route,query=""]=path.split("?");
    const url=new URL("/api/montra",location.origin);
    url.searchParams.set("path","/api"+route);
    for(const [k,v] of new URLSearchParams(query))url.searchParams.set(k,v);
    return url.toString();
  }
  async function api(path){
    const response=await fetch(proxyUrl(path),{headers:{accept:"application/json"},cache:"no-store"});
    const envelope=await response.json().catch(()=>({}));
    if(!response.ok||!envelope.data)throw new Error(envelope.detail||envelope.error||("HTTP "+response.status));
    return {data:envelope.data,fetchedAt:envelope.fetchedAt||null};
  }
  function wei18(raw){
    try{if(raw==null)return null;const n=BigInt(raw);const scale=10n**18n;return Number(n/scale)+Number(n%scale)/1e18;}catch{return null;}
  }
  function ageDays(raw){
    const stamp=number(raw);if(stamp===null||stamp<=0)return null;
    return Math.max(0,(Date.now()-stamp)/86400000);
  }
  function activePositions(payload){
    const rows=Array.isArray(payload?.positions)?payload.positions:[];
    return rows.filter(p=>{try{return p.closedAt==null&&BigInt(p.liquidity||"0")>0n;}catch{return false;}}).length;
  }
  async function loadAsset(asset){
    const results=await Promise.allSettled([
      api("/tokens/"+asset.address),
      api("/directory/tokens/"+asset.address),
      api("/tokens/"+asset.address+"/holders?limit=20"),
      api("/tokens/"+asset.address+"/liquidity")
    ]);
    const get=i=>results[i].status==="fulfilled"?results[i].value.data:null;
    const detail=get(0)||{},directory=get(1)||{},holders=get(2)||{},liquidity=get(3)||{};
    const depthHype=wei18(directory.token?.depthWei);
    return {
      ...asset,detail,directory,holders,liquidity,
      errors:results.map((r,i)=>r.status==="rejected"?["detail","directory","holders","liquidity"][i]+": "+r.reason.message:null).filter(Boolean),
      priceUsd:number(detail.priceUsd),
      volume24hUsd:number(detail.volume24hUsd),
      volume1hUsd:number(detail.volume1hUsd),
      quoteSymbol:detail.quote?.symbol||null,
      quoteUsd:number(detail.quote?.usd),
      depthHype,
      holdersCount:number(holders.count??detail.holders),
      top10Pct:number(holders.top10Pct),
      creatorPct:number(holders.creatorPct),
      traders1h:number(detail.traders1h),
      change24hPct:number(detail.change24hPct),
      launchedAt:detail.launchedAt,
      ageDays:ageDays(detail.launchedAt),
      graduationStage:detail.graduation?.stage||null,
      lpActive:detail.lpLine?.active===true,
      activePositions:activePositions(liquidity),
      fetchedAt:[results[0],results[1],results[2],results[3]].find(r=>r.status==="fulfilled")?.value.fetchedAt||null
    };
  }
  function applyGates(row,hypeUsd){
    row.depthUsd=row.depthHype!==null&&hypeUsd!==null?row.depthHype*hypeUsd:null;
    row.gates={
      age:row.ageDays!==null&&row.ageDays>=GATES.ageDays,
      graduated:row.graduationStage==="graduated",
      liquidity:row.depthUsd!==null&&row.depthUsd>=GATES.depthUsd,
      volume:row.volume24hUsd!==null&&row.volume24hUsd>=GATES.volume24hUsd,
      holders:row.holdersCount!==null&&row.holdersCount>=GATES.holders,
      concentration:row.top10Pct!==null&&row.top10Pct<=GATES.top10Pct,
      recentActivity:row.traders1h!==null&&row.traders1h>=GATES.traders1h,
      lpActive:row.lpActive,
      activePosition:row.activePositions>0
    };
    row.eligible=Object.values(row.gates).every(Boolean);
    row.failures=Object.entries(row.gates).filter(([,v])=>!v).map(([k])=>k);
    return row;
  }
  function render(rows,hypeUsd){
    const pass=rows.filter(r=>r.eligible).length;
    $("elixPass").textContent=pass+" / "+rows.length;
    $("elixDepth").textContent=fmtUsd(rows.reduce((s,r)=>s+(r.depthUsd||0),0));
    $("elixVolume").textContent=fmtUsd(rows.reduce((s,r)=>s+(r.volume24hUsd||0),0));
    $("elixHype").textContent=fmtUsd(hypeUsd);
    $("elixSourceState").textContent=rows.some(r=>r.errors.length)?"Some API evidence unavailable":"Proxy connected · live responses";
    $("elixUpdated").textContent="UPDATED · "+new Date().toLocaleTimeString();
    $("elixAssets").innerHTML=rows.map(row=>{
      const chips=Object.entries(row.gates).map(([key,ok])=>'<span class="elix-gate-chip '+(ok?"pass":"")+'">'+(ok?"✓ ":"× ")+esc(key.replace(/[A-Z]/g,m=>" "+m.toLowerCase()))+'</span>').join("");
      const amount=row.priceUsd&&row.priceUsd>0?fmtNum(25/row.priceUsd,2)+" "+esc(row.symbol):"—";
      return '<article class="elix-asset"><div class="elix-asset-top"><div><div class="elix-asset-name">'+esc(row.name)+'</div><div class="elix-asset-symbol">$'+esc(row.symbol)+'</div></div><span class="elix-weight">25% PROPOSED</span></div>'+
        '<div class="elix-price">'+fmtPrice(row.priceUsd)+'</div><div class="elix-change '+(row.change24hPct>=0?"positive":"negative")+'">'+(row.change24hPct===null?"":(row.change24hPct>0?"+":"")+fmtNum(row.change24hPct,2)+"% · 24h")+"</div>"+
        '<div class="elix-asset-metrics">'+
          '<div class="elix-metric"><small>POOL DEPTH</small><b>'+fmtUsd(row.depthUsd)+'</b></div>'+
          '<div class="elix-metric"><small>24H VOLUME</small><b>'+fmtUsd(row.volume24hUsd)+'</b></div>'+
          '<div class="elix-metric"><small>HOLDERS</small><b>'+fmtNum(row.holdersCount)+'</b></div>'+
          '<div class="elix-metric"><small>TOP 10 HOLDERS</small><b>'+(row.top10Pct===null?"—":fmtNum(row.top10Pct,1)+"%")+'</b></div>'+
          '<div class="elix-metric"><small>TRADERS · 1H</small><b>'+fmtNum(row.traders1h)+'</b></div>'+
          '<div class="elix-metric"><small>AGE</small><b>'+(row.ageDays===null?"—":fmtNum(row.ageDays,1)+" days")+'</b></div>'+
          '<div class="elix-metric"><small>DEPTH · HYPE</small><b>'+fmtNum(row.depthHype,2)+' HYPE</b></div>'+
          '<div class="elix-metric"><small>INDICATIVE $25 LEG</small><b>'+amount+'</b></div>'+
        '</div><div class="elix-gate-list">'+chips+'</div>'+
        '<div class="elix-card-foot"><span>'+(row.eligible?'<b class="positive">PASS · all gates</b>':'<b class="negative">WATCH · '+row.failures.length+' gates</b>')+'</span><a href="https://montramarkets.xyz/token/'+encodeURIComponent(row.address)+'" target="_blank" rel="noreferrer">Open token ↗</a></div>'+
        (row.errors.length?'<div class="elix-card-foot"><span class="negative">'+esc(row.errors.join(" · "))+'</span></div>':"")+
        '</article>';
    }).join("");
  }
  async function refresh(){
    $("elixSourceState").textContent="Refreshing public indexer…";
    $("elixAssets").innerHTML='<div class="elix-loading">Refreshing token, liquidity and holder evidence…</div>';
    try{
      const rows=await Promise.all(BASKET.map(loadAsset));
      const hypeUsd=rows.find(r=>r.quoteSymbol==="HYPE"&&r.quoteUsd>0)?.quoteUsd??null;
      rows.forEach(row=>applyGates(row,hypeUsd));
      render(rows,hypeUsd);
    }catch(error){
      $("elixSourceState").textContent="Source unavailable";
      $("elixAssets").innerHTML='<div class="elix-error">Live Montra data is temporarily unavailable: '+esc(error.message)+'. Refresh to retry.</div>';
    }
  }
  $("elixRefresh").addEventListener("click",refresh);
  refresh();
  setInterval(refresh,60000);
})();

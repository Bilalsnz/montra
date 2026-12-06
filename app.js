// Montra Radar — no fabricated production data.
// API host is named by the current official docs. Route shapes below are
// documented in Montra's earlier public API reference and are runtime-checked.
const API_POLL_MS = 60_000;
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const toNum = v => v == null || v === "" ? null : Number(v);
const short = v => v ? String(v).slice(0,6)+"…"+String(v).slice(-4) : "—";
const usd = v => { const n=toNum(v); if(n===null||!Number.isFinite(n)) return "—"; return n>=1e9?"$"+(n/1e9).toFixed(2)+"B":n>=1e6?"$"+(n/1e6).toFixed(2)+"M":n>=1e3?"$"+(n/1e3).toFixed(1)+"K":"$"+n.toFixed(2); };
const count = v => {const n=toNum(v);return n===null||!Number.isFinite(n)?"—":Math.round(n).toLocaleString();};
const price = v => {const n=toNum(v);if(n===null||!Number.isFinite(n))return "—";return n<0.000001?n.toExponential(3):n<1?n.toPrecision(5):n.toLocaleString(undefined,{maximumFractionDigits:5});};
let markets=[], marketTab="trending", feedFilter="all", stream=null, pollTimer=null, apiOnline=false;
let latestStats=null, lastApiError="Waiting for first API check.";
function toast(msg){const el=$("#toast");if(!el)return;el.textContent=msg;el.classList.add("show");clearTimeout(window.__toastTimer);window.__toastTimer=setTimeout(()=>el.classList.remove("show"),3000);}
const CACHE_PREFIX = "montra-radar:v1:";
function readCache(key){
  try { const value=localStorage.getItem(CACHE_PREFIX+key); return value?JSON.parse(value):null; } catch { return null; }
}
function writeCache(key,value){
  try { localStorage.setItem(CACHE_PREFIX+key,JSON.stringify({savedAt:new Date().toISOString(),value})); } catch {}
}
async function api(path,timeout=15000){
  const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),timeout);
  try{
    const url="/api/montra?path="+encodeURIComponent(path.split("?")[0]);
    const urlSearch=new URLSearchParams();
    const query=path.includes("?")?new URLSearchParams(path.split("?")[1]):new URLSearchParams();
    query.forEach((value,key)=>urlSearch.set(key,value));
    const requestUrl=url+(urlSearch.size?"&"+urlSearch.toString():"");
    const res=await fetch(requestUrl,{method:"GET",headers:{Accept:"application/json"},signal:ctl.signal,cache:"no-store"});
    const body=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(body.detail||body.error||("HTTP "+res.status+" from Montra proxy"));
    if(!body||!("data" in body))throw new Error("Montra proxy returned an unexpected response.");
    return body.data;
  }catch(e){
    if(e.name==="AbortError")throw new Error("Request timed out contacting the Montra data service.");
    if(e instanceof TypeError)throw new Error("The Montra Radar data service could not be reached.");
    throw e;
  }finally{clearTimeout(timer);}
}
function setState(ok,message){
  apiOnline=ok;lastApiError=message;
  const notice=$(".data-notice");
  if(notice)notice.innerHTML='<span class="notice-icon">ⓘ</span><span><b>'+(ok?"Montra API responding.":"Live data unavailable.")+'</b> '+esc(message)+'</span>';
  const updated=$("#lastUpdated");
  if(updated)updated.textContent=(ok?"API CHECK · ":"LAST ERROR · ")+new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
  const label=$(".source-label");
  if(label)label.textContent=ok?"SOURCE · MONTRA API":"SOURCE · NO LIVE CONNECTION";
  const status=$("#streamStatus");
  if(status && !stream)status.textContent=ok?"waiting for stream":"offline";
}
function tokenList(payload){
  if(Array.isArray(payload))return payload;
  if(Array.isArray(payload?.tokens))return payload.tokens;
  if(Array.isArray(payload?.data))return payload.data;
  throw new Error("The token endpoint returned an unknown response shape.");
}
function normalize(t){
  return {
    address:t.address||t.token||"",symbol:t.symbol||"UNKNOWN",name:t.name||t.symbol||"Unnamed token",
    imageUrl:t.imageUrl||null,priceUsd:toNum(t.priceUsd),price:toNum(t.price),
    quoteSymbol:t.quote?.symbol||"",change:toNum(t.change24hPct),
    marketCapUsd:toNum(t.marketCapUsd),marketCap:toNum(t.marketCap),
    volume24hUsd:toNum(t.volume24hUsd),volume24h:toNum(t.volume24h),
    holders:toNum(t.holders),swaps:toNum(t.swaps),stage:t.graduation?.stage||""
  };
}
function renderMarkets(){
  const input=$("#marketSearch");
  const q=(input?.value||"").trim().toLowerCase();
  let rows=markets.filter(t=>(t.symbol+" "+t.name+" "+t.address).toLowerCase().includes(q));
  if(marketTab==="gainers")rows.sort((a,b)=>(b.change??-Infinity)-(a.change??-Infinity));
  if(marketTab==="volume")rows.sort((a,b)=>(b.volume24hUsd??-Infinity)-(a.volume24hUsd??-Infinity));
  const body=$("#marketRows");
  if(!body)return;
  if(!rows.length){
    body.innerHTML='<tr><td colspan="7" class="empty-state">'+(apiOnline?"No tokens matched your search.":"Live markets could not be loaded. Use Refresh to retry; no sample tokens are being presented as real.")+'</td></tr>';
  }else{
    body.innerHTML=rows.map(t=>{
      const avatar=t.imageUrl?'<img src="'+esc(t.imageUrl)+'" alt="" loading="lazy">':esc(t.symbol.slice(0,1));
      const p=t.priceUsd!==null?"$"+price(t.priceUsd):(t.price!==null?price(t.price)+" "+esc(t.quoteSymbol):"—");
      const cap=t.marketCapUsd!==null?usd(t.marketCapUsd):usd(t.marketCap);
      const vol=t.volume24hUsd!==null?usd(t.volume24hUsd):"—";
      const change=t.change===null?"—":(t.change>0?"+":"")+t.change.toFixed(2)+"%";
      return '<tr><td class="asset-cell"><span class="token-avatar">'+avatar+'</span><span class="asset-name">'+esc(t.symbol)+'<small>'+esc(t.name)+'</small></span></td><td>'+p+'</td><td class="'+(t.change===null?"":t.change>=0?"positive":"negative")+'">'+change+'</td><td>'+cap+'</td><td>'+vol+'</td><td>'+count(t.holders)+'</td><td><a class="row-link" href="https://montra.exchange/" target="_blank" rel="noreferrer" aria-label="Open Montra">↗</a></td></tr>';
    }).join("");
  }
  $("#marketCount").textContent=apiOnline?"Showing "+rows.length+" indexed Montra markets":"No live market rows · API unavailable";
}
function renderMetrics(stats){
  const s=stats?.stats||stats||{};
  const tokens=s.tokens??s.launches??s.totalTokens??s.total;
  const holders=s.holders??s.totalHolders;
  const swaps=s.swaps??s.trades;
  const vol24=s.volume24hUsd??s.volume24h;
  $("#metricMarkets").textContent=count(tokens);
  $("#metricVolume").textContent=usd(vol24);
  $("#metricHolders").textContent=count(holders);
  $("#metricTrades").textContent=count(swaps);
  const foot=document.querySelectorAll(".metric-foot small");
  if(foot.length>=3){foot[0].textContent=tokens==null?"not supplied by API":"live API";foot[1].textContent=vol24==null?"24h field unavailable":"live API";foot[2].textContent=holders==null?"not supplied by API":"live API";}
}
async function renderArchive(){
  const root=$("#archiveRows"),select=$("#weekSelect");
  root.innerHTML='<div class="empty-state">Loading dated market snapshots…</div>';
  try{
    const response=await fetch("/data/market-archive/index.json",{cache:"no-store"});
    if(!response.ok)throw new Error("No archived snapshots yet");
    const index=await response.json(),snapshots=Array.isArray(index.snapshots)?index.snapshots:[];
    if(!snapshots.length)throw new Error("No archived snapshots yet");
    select.innerHTML=snapshots.map((item,i)=>'<option value="'+esc(item.file)+'" '+(i===0?"selected":"")+'>'+esc(item.week)+'</option>').join("");
    select.disabled=false;
    async function show(file){
      const result=await fetch("/"+file.replace(/^\\//,""),{cache:"no-store"});
      if(!result.ok)throw new Error("Snapshot file unavailable");
      const snapshot=await result.json();
      root.innerHTML=(snapshot.entries||[]).map(row=>'<div class="rank-row"><span class="rank-number">#'+count(row.rank)+'</span><span class="rank-token">'+esc(row.symbol||"—")+'<small>'+esc(row.name||"")+'</small></span><span class="rank-mcap">'+usd(row.marketCapUsd)+'</span><span class="rank-change">'+(row.change24hPct==null?"—":(row.change24hPct>0?"+":"")+Number(row.change24hPct).toFixed(2)+"%")+'</span></div>').join("")
        +'<p class="lookup-result">Captured '+esc(new Date(snapshot.capturedAt).toLocaleString())+'. '+esc(snapshot.methodology||"Dated market snapshot.")+' <a href="https://montra.exchange/" target="_blank" rel="noreferrer">Official Montra ↗</a></p>';
    }
    select.onchange=()=>show(select.value).catch(error=>root.textContent=error.message);
    await show(select.value);
    const badge=document.querySelector("#archive .source-label");if(badge)badge.textContent="SOURCE · DATED MARKET SNAPSHOTS";
  }catch(error){
    root.innerHTML='<div class="empty-state archive-empty"><b>Archive is collecting its first verified snapshot.</b><p>The weekly capture runs automatically on Sunday. Each entry will be saved with its timestamp and source; no backfilled or invented rankings.</p><a href="https://montra.exchange/" target="_blank" rel="noreferrer">View live Montra markets ↗</a></div>';
    if(select){select.innerHTML='<option value="">Awaiting first weekly capture</option>';select.disabled=true;}
  }
}
function renderPoints(){
  const root=$("#pointsRows");
  root.innerHTML='<div class="empty-state">Loading the latest verified public points snapshot…</div>';
  fetch("/data/points-board-snapshot-2026-12-06.json",{cache:"no-store"})
    .then(response=>{if(!response.ok)throw new Error("Snapshot unavailable");return response.json();})
    .then(snapshot=>{
      const rows=Array.isArray(snapshot.entries)?snapshot.entries:[];
      if(!rows.length)throw new Error("No verified entries");
      root.innerHTML=rows.map(row=>'<div class="points-row"><span class="wallet-short"><b>#'+count(row.rank)+'</b> '+esc(row.wallet)+'</span><span class="points-score">'+count(row.points)+' pts</span></div>').join("")
        +'<p class="lookup-result">Dated snapshot · '+esc(new Date(snapshot.capturedAt).toLocaleString())+'. Source: <a href="'+esc(snapshot.source)+'" target="_blank" rel="noreferrer">official Montra Season 2 board ↗</a>. This is not a live API feed; rankings and points can change and remain subject to review.</p>';
    })
    .catch(()=>{
      root.innerHTML='<div class="points-row"><span class="wallet-short">Official Season 2 points board</span><a class="points-score" href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Open live board ↗</a></div><p class="lookup-result">The public market API does not document a points endpoint. No wallet scores are inferred from trading activity.</p>';
    });
}
function renderFeed(){
  const rows=window.__feed||[];
  const filtered=rows.filter(x=>feedFilter==="all"||x.type===feedFilter);
  $("#feedRows").innerHTML=filtered.length?filtered.map(x=>'<div class="feed-row '+esc(x.type)+'"><span class="feed-icon">'+esc(x.icon)+'</span><div><div class="feed-title">'+esc(x.title)+'</div><div class="feed-desc">'+esc(x.desc)+'</div></div><span class="feed-time">'+esc(x.time)+'</span></div>').join(""):'<div class="empty-state">No live trades received yet. This feed will populate when the Montra stream connection is established.</div>';
}
function addFeed(item){window.__feed=window.__feed||[];window.__feed.unshift(item);window.__feed=window.__feed.slice(0,40);renderFeed();}
function connectStream(){
  if(stream||!window.EventSource)return;
  stream=new EventSource("/api/stream");
  stream.onopen=()=>{$("#streamStatus").textContent="connected";const badge=document.querySelector(".badge-live");if(badge)badge.innerHTML='<i></i> LIVE STREAM';};
  stream.addEventListener("trade",e=>{
    let t;try{t=JSON.parse(e.data)}catch{return;}
    const buy=!!t.isBuy;
    addFeed({type:"market",icon:buy?"↗":"↘",title:(buy?"Buy":"Sell")+" · "+short(t.token),desc:"Wallet "+short(t.sender)+" · tx "+short(t.txHash)+" · block "+(t.block??"—"),time:new Date(Number(t.t)||Date.now()).toLocaleTimeString()});
    window.__liveTradeEvents=(window.__liveTradeEvents||0)+1;
    const liveCount=$("#liveSessionTrades");
    if(liveCount)liveCount.textContent=count(window.__liveTradeEvents);
  });
  stream.onerror=()=>{$("#streamStatus").textContent="reconnecting";};
}
async function refresh(){
  const btn=$("#refreshBtn");if(btn)btn.disabled=true;
  try{
    const [tokenPayload,statsPayload]=await Promise.all([
      api("/api/tokens?sort=trending&limit=50"),
      api("/api/stats").catch(()=>null)
    ]);
    const list=tokenList(tokenPayload);
    markets=list.map(normalize);
    const indexedTotal=toNum(tokenPayload?.total ?? tokenPayload?.pagination?.total ?? tokenPayload?.meta?.total);
    $("#metricMarkets").textContent=count(indexedTotal ?? list.length);
    const tokenFoot=document.querySelectorAll(".metric-foot small")[0];
    if(tokenFoot)tokenFoot.textContent=indexedTotal===null?"loaded page · total unavailable":"total indexed by Montra";
    writeCache("markets",markets);
    if(statsPayload){latestStats=statsPayload;renderMetrics(statsPayload);writeCache("stats",statsPayload);}
    setState(true,"Live market data received through Montra Radar's server-side proxy. Cached snapshots are retained if the upstream API goes offline.");
    renderMarkets();
    connectStream();
  }catch(err){
    const cachedMarkets=readCache("markets"),cachedStats=readCache("stats");
    if(cachedMarkets?.value?.length){
      markets=cachedMarkets.value;
      if(cachedStats?.value){latestStats=cachedStats.value;renderMetrics(latestStats);}
      renderMarkets();
      const when=new Date(cachedMarkets.savedAt);
      setState(false,"Showing last successful snapshot from "+when.toLocaleString()+". Live refresh failed: "+err.message);
      const updated=$("#lastUpdated");if(updated)updated.textContent="STALE · "+when.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
      const notice=$(".data-notice");if(notice)notice.classList.add("is-stale");
    }else{
      markets=[];renderMarkets();setState(false,err.message+" No cached snapshot exists yet; retry will continue automatically.");
    }
  }finally{if(btn)btn.disabled=false;}
}
async function lookupWallet(){
  const input=$("#walletInput").value.trim(),out=$("#walletResult");
  if(!/^0x[a-fA-F0-9]{40}$/.test(input)){out.textContent="Enter a valid EVM wallet address (0x followed by 40 hexadecimal characters).";return;}
  out.textContent="Checking indexed wallet activity…";
  try{
    const [holdings,trades,launches]=await Promise.all([
      api("/api/wallets/"+input+"/holdings").catch(()=>null),
      api("/api/wallets/"+input+"/trades").catch(()=>null),
      api("/api/wallets/"+input+"/launches").catch(()=>null)
    ]);
    if(!holdings&&!trades&&!launches)throw new Error("Wallet endpoints are not responding on the current API host.");
    const asRows=value=>Array.isArray(value)?value:(Array.isArray(value?.holdings)?value.holdings:Array.isArray(value?.trades)?value.trades:Array.isArray(value?.launches)?value.launches:Array.isArray(value?.tokens)?value.tokens:Array.isArray(value?.data)?value.data:[]);
    const h=asRows(holdings), t=asRows(trades), l=asRows(launches);
    out.innerHTML='<div class="wallet-summary"><b>'+esc(short(input))+'</b><span>Holdings: '+count(h.length)+'</span><span>Recent trades: '+count(t.length)+'</span><span>Launches: '+count(l.length)+'</span></div><p>These are indexed market-activity results, not Season 2 points. <a href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Check official points ↗</a></p>';
  }catch(e){
    out.textContent=e.message+" You can still check Season 2 points on Montra's official page.";
    out.innerHTML=esc(e.message)+' <a href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Open official points checker ↗</a>';
  }
}
function init(){
  renderArchive();renderPoints();renderFeed();renderMarkets();
  document.querySelectorAll("[data-market-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-market-tab]").forEach(x=>x.classList.toggle("active",x===b));marketTab=b.dataset.marketTab;renderMarkets();}));
  $("#marketSearch").addEventListener("input",renderMarkets);
  document.querySelectorAll("[data-feed-filter]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-feed-filter]").forEach(x=>x.classList.toggle("active",x===b));feedFilter=b.dataset.feedFilter;renderFeed();}));
  $("#lookupBtn").addEventListener("click",lookupWallet);
  $("#walletInput").addEventListener("keydown",e=>{if(e.key==="Enter")lookupWallet();});
  $("#refreshBtn").addEventListener("click",()=>{refresh();toast("Retrying Montra data connection…");});
  $("#menuBtn").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
  document.querySelectorAll(".nav-link").forEach(a=>a.addEventListener("click",()=>$(".main-nav").classList.remove("open")));
  refresh();pollTimer=setInterval(refresh,API_POLL_MS);
}
document.addEventListener("DOMContentLoaded",init);

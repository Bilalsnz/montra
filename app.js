// Montra Radar — no fabricated production data.
// API host is named by the current official docs. Route shapes below are
// documented in Montra's earlier public API reference and are runtime-checked.
const API_BASE = "https://api.montraxyz.com";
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
async function api(path,timeout=12000){
  const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),timeout);
  try{
    const res=await fetch(API_BASE+path,{method:"GET",headers:{Accept:"application/json"},signal:ctl.signal,cache:"no-store"});
    if(!res.ok)throw new Error("HTTP "+res.status+" from "+path);
    const type=res.headers.get("content-type")||"";
    if(!type.includes("json")&&!path.includes("/stream"))throw new Error("Unexpected response type from "+path);
    return await res.json();
  }catch(e){
    if(e.name==="AbortError")throw new Error("Request timed out contacting Montra's API.");
    if(e instanceof TypeError)throw new Error("Browser could not reach the API (network, DNS or CORS).");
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
function renderArchive(){
  $("#archiveRows").innerHTML='<div class="empty-state archive-empty"><b>No verified historical snapshots yet.</b><p>We will only add weekly rankings after recording a dated snapshot from Montra’s official Top 10 board. No invented weeks or token ranks.</p><a href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">View official Montra leaderboard ↗</a></div>';
  const select=$("#weekSelect");
  if(select){select.innerHTML='<option value="">Verified snapshots only</option>';select.disabled=true;}
}
function renderPoints(){
  $("#pointsRows").innerHTML='<div class="points-row"><span class="wallet-short">Official Season 2 points board</span><a class="points-score" href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Open live board ↗</a></div><p class="lookup-result">Points shown by Montra are authoritative. The public market API documentation does not specify a points endpoint, so this dashboard links to the official board instead of inventing wallet scores.</p>';
}
function renderFeed(){
  const rows=window.__feed||[];
  const filtered=rows.filter(x=>feedFilter==="all"||x.type===feedFilter);
  $("#feedRows").innerHTML=filtered.length?filtered.map(x=>'<div class="feed-row '+esc(x.type)+'"><span class="feed-icon">'+esc(x.icon)+'</span><div><div class="feed-title">'+esc(x.title)+'</div><div class="feed-desc">'+esc(x.desc)+'</div></div><span class="feed-time">'+esc(x.time)+'</span></div>').join(""):'<div class="empty-state">No live trades received yet. This feed will populate when the Montra stream connection is established.</div>';
}
function addFeed(item){window.__feed=window.__feed||[];window.__feed.unshift(item);window.__feed=window.__feed.slice(0,40);renderFeed();}
function connectStream(){
  if(stream||!window.EventSource)return;
  stream=new EventSource(API_BASE+"/api/stream");
  stream.onopen=()=>{$("#streamStatus").textContent="connected";const badge=document.querySelector(".badge-live");if(badge)badge.innerHTML='<i></i> LIVE STREAM';};
  stream.addEventListener("trade",e=>{
    let t;try{t=JSON.parse(e.data)}catch{return;}
    const buy=!!t.isBuy;
    addFeed({type:"market",icon:buy?"↗":"↘",title:(buy?"Buy":"Sell")+" · "+short(t.token),desc:"Wallet "+short(t.sender)+" · tx "+short(t.txHash)+" · block "+(t.block??"—"),time:new Date(Number(t.t)||Date.now()).toLocaleTimeString()});
    const n=Number($("#metricTrades").textContent.replace(/,/g,""));
    if(Number.isFinite(n))$("#metricTrades").textContent=count(n+1);
  });
  stream.onerror=()=>{$("#streamStatus").textContent="reconnecting";};
}
async function refresh(){
  const btn=$("#refreshBtn");if(btn)btn.disabled=true;
  try{
    // Token route shape is validated before any result is called live.
    const [tokenPayload,statsPayload]=await Promise.all([
      api("/api/tokens?sort=trending&limit=50"),
      api("/api/stats").catch(()=>null)
    ]);
    const list=tokenList(tokenPayload);
    markets=list.map(normalize);
    if(statsPayload){latestStats=statsPayload;renderMetrics(statsPayload);}
    renderMarkets();setState(true,"Token index loaded. Fields not returned by the API remain unavailable rather than being estimated.");
    connectStream();
  }catch(err){
    markets=[];renderMarkets();setState(false,err.message+" Check the documented endpoint/host compatibility; retry is safe.");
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
    const h=holdings?.holdings||holdings?.tokens||holdings?.data||[];
    const t=trades?.trades||trades?.data||[];
    const l=launches?.launches||launches?.tokens||launches?.data||[];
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

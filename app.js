const API_BASE = "https://api.montraxyz.com";
const API_POLL_MS = 60_000;
const sampleMarkets = [
  {symbol:"NOVA",name:"Nova Protocol",price:"$0.0842",change:18.42,cap:2840000,volume:624000,holders:1842,icon:"N"},
  {symbol:"FLUX",name:"Flux Finance",price:"$0.0318",change:12.08,cap:1760000,volume:418000,holders:1204,icon:"F"},
  {symbol:"MINT",name:"Mint Club",price:"$0.1260",change:8.73,cap:3940000,volume:382000,holders:2931,icon:"M"},
  {symbol:"ORBIT",name:"Orbit Labs",price:"$0.0094",change:5.21,cap:920000,volume:207000,holders:876,icon:"O"},
  {symbol:"BYTE",name:"Byte Culture",price:"$0.0028",change:-3.64,cap:412000,volume:191000,holders:653,icon:"B"},
  {symbol:"KITE",name:"Kite Network",price:"$0.0571",change:-7.12,cap:2180000,volume:166000,holders:1477,icon:"K"}
];
const archive = {
  current:[["NOVA","Nova Protocol","$2.84M","+18.4%"],["MINT","Mint Club","$3.94M","+8.7%"],["KITE","Kite Network","$2.18M","−7.1%"],["FLUX","Flux Finance","$1.76M","+12.1%"],["ORBIT","Orbit Labs","$920K","+5.2%"]],
  previous:[["MINT","Mint Club","$3.61M","+14.2%"],["KITE","Kite Network","$2.06M","+9.8%"],["NOVA","Nova Protocol","$2.12M","+6.1%"],["BYTE","Byte Culture","$488K","−2.3%"],["FLUX","Flux Finance","$1.52M","+4.7%"]]
};
const feed = [];
let markets = sampleMarkets, marketTab = "trending", feedFilter = "all";
let liveMarkets = false, stream = null, streamTrades = 0;
const $ = s => document.querySelector(s);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = value => value == null || value === "" ? null : Number(value);
const fmtUsd = n => n == null || !Number.isFinite(Number(n)) ? "—" : Number(n) >= 1e6 ? "$"+(Number(n)/1e6).toFixed(2)+"M" : Number(n) >= 1e3 ? "$"+(Number(n)/1e3).toFixed(1)+"K" : "$"+Number(n).toFixed(4);
const fmtPrice = n => n == null || !Number.isFinite(Number(n)) ? "—" : Number(n) < .0001 ? Number(n).toExponential(2) : Number(n).toPrecision(5);
const fmtCount = n => n == null || !Number.isFinite(Number(n)) ? "—" : Number(n).toLocaleString();
const fmt = n => fmtUsd(n);
function toast(msg){const el=$("#toast");el.textContent=msg;el.classList.add("show");clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>el.classList.remove("show"),2800)}
async function getJson(path, timeout=12000){
  const controller = new AbortController(), timer = setTimeout(()=>controller.abort(),timeout);
  try {
    const response = await fetch(API_BASE+path,{signal:controller.signal,headers:{Accept:"application/json"}});
    if(response.status===429) throw new Error("Montra API rate limit reached (429). Try again shortly.");
    if(!response.ok) throw new Error("Montra API returned HTTP "+response.status+" for "+path);
    return await response.json();
  } finally { clearTimeout(timer); }
}
function normalizeToken(t){
  return {
    symbol:t.symbol || "TOKEN", name:t.name || t.symbol || "Unnamed token",
    priceUsd:num(t.priceUsd), price:num(t.price), quote:t.quote?.symbol || "",
    change:num(t.change24hPct), capUsd:num(t.marketCapUsd), cap:num(t.marketCap),
    volumeUsd:num(t.volume24hUsd), volume:num(t.volume24h), holders:num(t.holders),
    address:t.address || "", imageUrl:t.imageUrl || "", launchedAt:num(t.launchedAt),
    stage:t.graduation?.stage || "—"
  };
}
function renderMarkets(){
  const q=$("#marketSearch").value.trim().toLowerCase();
  let rows=markets.filter(x=>(x.symbol+" "+x.name).toLowerCase().includes(q));
  if(marketTab==="gainers") rows.sort((a,b)=>(b.change??-Infinity)-(a.change??-Infinity));
  if(marketTab==="volume") rows.sort((a,b)=>(b.volumeUsd??b.volume??-Infinity)-(a.volumeUsd??a.volume??-Infinity));
  if(marketTab==="trending" && !liveMarkets) rows.sort((a,b)=>(b.cap??0)-(a.cap??0));
  $("#marketRows").innerHTML=rows.map(x=>{
    const price=x.priceUsd!=null?"$"+fmtPrice(x.priceUsd):x.price!=null?fmtPrice(x.price)+" "+esc(x.quote):"—";
    const cap=x.capUsd??x.cap, volume=x.volumeUsd??x.volume;
    const icon=x.imageUrl?'<img src="'+esc(x.imageUrl)+'" alt="" loading="lazy">':esc((x.symbol||"?").slice(0,1));
    return '<tr><td class="asset-cell"><span class="token-avatar">'+icon+'</span><span class="asset-name">'+esc(x.symbol)+'<small>'+esc(x.name)+'</small></span></td><td>'+price+'</td><td class="'+(x.change==null?"":x.change>=0?"positive":"negative")+'">'+(x.change==null?"—":(x.change>0?"+":"")+x.change.toFixed(2)+"%")+'</td><td>'+fmt(cap)+'</td><td>'+fmt(volume)+'</td><td>'+fmtCount(x.holders)+'</td><td><a class="row-link" href="'+(x.address?"https://montra.exchange/":"https://montra.exchange/")+'" target="_blank" rel="noreferrer" aria-label="Open Montra">↗</a></td></tr>';
  }).join("")||'<tr><td colspan="7">No matching markets found.</td></tr>';
  $("#marketCount").textContent="Showing "+rows.length+" "+(liveMarkets?"live indexed markets":"illustrative preview markets");
}
function renderArchive(){
  const key=$("#weekSelect").value;
  $("#archiveRows").innerHTML=archive[key].map((x,i)=>'<div class="rank-row"><span class="rank-number">'+String(i+1).padStart(2,"0")+'</span><span class="rank-token">'+esc(x[0])+'<small>'+esc(x[1])+'</small></span><span class="rank-mcap">'+esc(x[2])+'</span><span class="rank-change">'+esc(x[3])+'</span></div>').join("");
}
function renderLeaders(){
  $("#pointsRows").innerHTML='<div class="points-row"><span class="wallet-short">Official Season 2 leaderboard</span><a class="points-score" href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Open source ↗</a></div><p class="lookup-result">Montra’s documented market API does not expose a points leaderboard. We will not estimate points from trades or display invented wallet scores.</p>';
}
function renderFeed(){
  const rows=feed.filter(x=>feedFilter==="all"||x.type===feedFilter);
  $("#feedRows").innerHTML=rows.map(x=>'<div class="feed-row '+esc(x.type)+'"><span class="feed-icon">'+esc(x.icon)+'</span><div><div class="feed-title">'+esc(x.title)+'</div><div class="feed-desc">'+esc(x.desc)+'</div></div><span class="feed-time">'+esc(x.time)+'</span></div>').join("")||'<div class="feed-row"><div class="feed-desc">Waiting for indexed trade activity…</div></div>';
}
function setSourceState(isLive, detail){
  liveMarkets=isLive;
  $(".data-notice").innerHTML='<span class="notice-icon">ⓘ</span><span><b>'+(isLive?"Live market data connected.":"Preview / fallback mode.")+'</b> '+esc(detail)+'</span>';
  $("#streamStatus").textContent=stream?"connected":(isLive?"polling":"not connected");
  $("#lastUpdated").textContent=(isLive?"API UPDATED · ":"PREVIEW · ")+new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
  $(".source-label").textContent=isLive?"SOURCE · MONTRA PUBLIC API":"SOURCE · SAMPLE DATA";
}
async function refreshLiveData(){
  try{
    const [tokenData,statsData]=await Promise.all([
      getJson("/api/tokens?sort=trending&limit=50"),
      getJson("/api/stats").catch(()=>null)
    ]);
    const list=Array.isArray(tokenData)?tokenData:(tokenData.tokens||tokenData.data||[]);
    if(!Array.isArray(list)) throw new Error("Unexpected token response shape; keeping preview data.");
    markets=list.map(normalizeToken);
    if(statsData){
      const s=statsData.stats||statsData;
      $("#metricMarkets").textContent=fmtCount(s.tokens??s.launches??s.totalTokens);
      $("#metricVolume").textContent=fmtUsd(s.volume24hUsd??s.volumeUsd??s.volume24h);
      $("#metricHolders").textContent=fmtCount(s.holders??s.totalHolders);
      $("#metricTrades").textContent=fmtCount(s.swaps??s.trades);
    }
    renderMarkets();setSourceState(true,"Prices, market caps, volume and holders are from Montra’s public read API. Points and historical rankings remain separate datasets.");
    if(!stream) connectTradeStream();
  }catch(error){
    setSourceState(false,error.message+" The dashboard will keep sample markets visibly marked as preview data.");
    if(!liveMarkets) renderMarkets();
  }
}
function connectTradeStream(){
  if(!("EventSource" in window)) return;
  try{
    stream=new EventSource(API_BASE+"/api/stream");
    stream.addEventListener("trade",event=>{
      streamTrades++;$("#metricTrades").textContent=fmtCount(streamTrades);
      let trade;try{trade=JSON.parse(event.data)}catch{return}
      feed.unshift({type:"market",icon:trade.isBuy?"↗":"↘",title:"Trade indexed · "+String(trade.token||"Montra token").slice(0,10),desc:(trade.isBuy?"Buy":"Sell")+" · wallet "+String(trade.sender||"").slice(0,8)+"… · transaction "+String(trade.txHash||"").slice(0,10)+"…",time:new Date(trade.t||Date.now()).toLocaleTimeString()});
      feed.splice(30);renderFeed();$("#streamStatus").textContent="connected";
    });
    stream.onerror=()=>{$("#streamStatus").textContent="reconnecting";};
    stream.onopen=()=>{$("#streamStatus").textContent="connected";};
  }catch{$("#streamStatus").textContent="unavailable";}
}
function init(){
  $("#metricMarkets").textContent="—";$("#metricVolume").textContent="—";$("#metricHolders").textContent="—";$("#metricTrades").textContent="—";
  renderMarkets();renderArchive();renderLeaders();renderFeed();
  document.querySelectorAll("[data-market-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-market-tab]").forEach(x=>x.classList.toggle("active",x===b));marketTab=b.dataset.marketTab;renderMarkets()}));
  $("#marketSearch").addEventListener("input",renderMarkets);$("#weekSelect").addEventListener("change",renderArchive);
  document.querySelectorAll("[data-feed-filter]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-feed-filter]").forEach(x=>x.classList.toggle("active",x===b));feedFilter=b.dataset.feedFilter;renderFeed()}));
  $("#lookupBtn").addEventListener("click",()=>{const v=$("#walletInput").value.trim();const out=$("#walletResult");if(!/^0x[a-fA-F0-9]{40}$/.test(v)){out.textContent="Enter a valid 42-character EVM address.";return}out.innerHTML='Wallet format is valid. Points are not exposed by the documented public market API. <a href="https://montra.exchange/airdrop/" target="_blank" rel="noreferrer">Check on Montra ↗</a>';});
  $("#walletInput").addEventListener("keydown",e=>{if(e.key==="Enter")$("#lookupBtn").click()});
  $("#refreshBtn").addEventListener("click",()=>{refreshLiveData();toast("Checking Montra’s public data API…")});
  $("#menuBtn").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
  document.querySelectorAll(".nav-link").forEach(a=>a.addEventListener("click",()=>$(".main-nav").classList.remove("open")));
  refreshLiveData();setInterval(refreshLiveData,API_POLL_MS);
}
document.addEventListener("DOMContentLoaded",init);

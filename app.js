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
let markets=[], marketTab="trending", feedFilter="all", stream=null, pollTimer=null, apiOnline=false, marketDataState="offline";
const FAVORITES_KEY="montra-radar:favorites:v1";
function loadFavorites(){try{const value=JSON.parse(localStorage.getItem(FAVORITES_KEY)||"[]");return new Map(value.filter(x=>x&&x.address).map(x=>[String(x.address).toLowerCase(),x]));}catch{return new Map();}}
let favorites=loadFavorites();
function saveFavorites(){try{localStorage.setItem(FAVORITES_KEY,JSON.stringify([...favorites.values()]));}catch{toast("Browser storage is full; favorite could not be saved.");}}
function toggleFavorite(address){const key=String(address||"").toLowerCase();if(!key)return;const token=markets.find(x=>String(x.address).toLowerCase()===key)||favorites.get(key);if(!token)return;if(favorites.has(key)){favorites.delete(key);toast(token.symbol+" removed from saved tokens");}else{favorites.set(key,{...token,savedAt:Date.now()});toast(token.symbol+" saved to your watchlist");}saveFavorites();renderMarkets();}
let latestStats=null, lastApiError="Waiting for first API check.";
function toast(msg){const el=$("#toast");if(!el)return;el.textContent=msg;el.classList.add("show");clearTimeout(window.__toastTimer);window.__toastTimer=setTimeout(()=>el.classList.remove("show"),3000);}
const CACHE_PREFIX = "montra-radar:v1:";
function readCache(key){return window.MontraReliability.readSnapshot(localStorage,key,CACHE_PREFIX);}
function writeCache(key,value){return window.MontraReliability.writeSnapshot(localStorage,key,value,CACHE_PREFIX);}
const retryDelay=window.MontraReliability.retryDelay;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(path,timeout=12000){
  const url="/api/montra?path="+encodeURIComponent(path.split("?")[0]);
  const query=path.includes("?")?new URLSearchParams(path.split("?")[1]):new URLSearchParams();
  const requestUrl=url+(query.size?"&"+query.toString():"");
  let lastError;
  for(let attempt=0;attempt<3;attempt++){
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeout);
    let response;
    try{
      response=await fetch(requestUrl,{method:"GET",headers:{Accept:"application/json"},signal:ctl.signal,cache:"no-store"});
      const body=await response.json().catch(()=>null);
      if(response.ok){
        if(!body||!("data" in body))throw Object.assign(new Error("Proxy returned an invalid JSON envelope."),{retryable:false});
        return body.data;
      }
      const message=body?.detail||body?.error||("HTTP "+response.status);
      lastError=new Error(message);
      if(!([408,425,429].includes(response.status)||response.status>=500))throw Object.assign(lastError,{retryable:false});
    }catch(error){
      lastError=error.name==="AbortError"?new Error("Request timed out contacting the Montra data service."):error instanceof TypeError?new Error("The Montra Radar data service could not be reached."):error;
      if(error.retryable===false)throw error;
    }finally{clearTimeout(timer);}
    if(attempt<2)await sleep(retryDelay(response,attempt));
  }
  throw lastError||new Error("Montra API request failed after retries.");
}
function setState(state,message,when){
  apiOnline=state==="live"||state==="stale";marketDataState=state;lastApiError=message;
  const notice=$(".data-notice");
  if(notice)notice.innerHTML='<span class="notice-icon">ⓘ</span><span><b>'+(state==="live"?"Market API live.":state==="stale"?"Market API stale.":"Market API unavailable.")+'</b> '+esc(message)+'</span>';
  notice?.classList.toggle("is-stale",state!=="live");
  const updated=$("#lastUpdated");
  if(updated)updated.textContent=(state==="live"?"MARKET LIVE · ":state==="stale"?"MARKET STALE · ":"MARKET OFFLINE · ")+(when?new Date(when).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}));
  const label=$("#markets .source-label");
  if(label)label.textContent=state==="live"?"SOURCE · MONTRA API":state==="stale"?"SOURCE · LAST SNAPSHOT":"SOURCE · UNAVAILABLE";
  const marketFoot=document.querySelectorAll(".metric-foot small")[0];
  if(marketFoot)marketFoot.textContent=state==="live"?"LIVE MARKET INDEX":state==="stale"?"STALE MARKET SNAPSHOT":"MARKET INDEX UNAVAILABLE";
}
function tokenList(payload){return window.MontraReliability.tokenRows(payload);}
function normalize(t){
  return {
    address:t.address||t.token||"",symbol:t.symbol||"UNKNOWN",name:t.name||t.symbol||"Unnamed token",
    imageUrl:t.imageUrl||null,priceUsd:toNum(t.priceUsd),price:toNum(t.price),
    quoteSymbol:t.quote?.symbol||"",change:toNum(t.change24hPct),
    marketCapUsd:toNum(t.marketCapUsd),marketCap:toNum(t.marketCap),
    volume24hUsd:toNum(t.volume24hUsd),volume24h:toNum(t.volume24h),
    holders:toNum(t.holders),swaps:toNum(t.swaps),lastTradeAt:t.lastTradeAt||null,stage:t.graduation?.stage||""
  };
}
function renderMarkets(){
  const countBadge=$("#favoriteCount");if(countBadge)countBadge.textContent=favorites.size;
  const input=$("#marketSearch");
  const q=(input?.value||"").trim().toLowerCase();
  let rows=(marketTab==="favorites"?[...favorites.values()]:markets).filter(t=>(t.symbol+" "+t.name+" "+t.address).toLowerCase().includes(q));
  if(marketTab==="gainers")rows.sort((a,b)=>(b.change??-Infinity)-(a.change??-Infinity));
  if(marketTab==="volume")rows.sort((a,b)=>(b.volume24hUsd??-Infinity)-(a.volume24hUsd??-Infinity));
  if(marketTab==="favorites")rows.sort((a,b)=>(b.savedAt||0)-(a.savedAt||0));
  const body=$("#marketRows");
  if(!body)return;
  if(!rows.length){
    body.innerHTML='<tr><td colspan="8" class="empty-state">'+(marketTab==="favorites"?(q?"No saved tokens match your search.":"No saved tokens yet. Tap ☆ beside any market to add it here."):(apiOnline?"No tokens matched your search.":"Live markets could not be loaded. Use Refresh to retry; no sample tokens are being presented as real."))+'</td></tr>';
  }else{
    body.innerHTML=rows.map(t=>{
      const avatar=t.imageUrl?'<img src="'+esc(t.imageUrl)+'" alt="" loading="lazy">':esc(t.symbol.slice(0,1));
      const noTrades=t.swaps===0&&!t.lastTradeAt;
      const p=noTrades?'<span class="no-trades">No trades yet</span>':(t.priceUsd!==null?"$"+price(t.priceUsd):(t.price!==null?price(t.price)+" "+esc(t.quoteSymbol):"—"));
      const cap=t.marketCapUsd!==null?usd(t.marketCapUsd):usd(t.marketCap);
      const vol=t.volume24hUsd!==null?usd(t.volume24hUsd):"—";
      const change=t.change===null?"—":(t.change>0?"+":"")+t.change.toFixed(2)+"%";
      return '<tr><td class="asset-cell"><span class="token-avatar">'+avatar+'</span><span class="asset-name">'+esc(t.symbol)+'<small>'+esc(t.name)+'</small></span></td><td>'+p+'</td><td class="'+(t.change===null?"":t.change>=0?"positive":"negative")+'">'+change+'</td><td>'+cap+'</td><td>'+vol+'</td><td>'+count(t.holders)+'</td><td><button class="favorite-btn '+(favorites.has(String(t.address).toLowerCase())?'is-saved':'')+'" data-favorite="'+esc(t.address)+'" aria-label="'+(favorites.has(String(t.address).toLowerCase())?'Remove from saved tokens':'Save token')+'" aria-pressed="'+favorites.has(String(t.address).toLowerCase())+'">'+(favorites.has(String(t.address).toLowerCase())?'★':'☆')+'</button></td><td><button class="market-share-btn" data-share-token="'+esc(t.address)+'" aria-label="Share '+esc(t.symbol)+' on X">𝕏</button></td></tr>';
    }).join("");
  }
  body.querySelectorAll("[data-favorite]").forEach(button=>button.addEventListener("click",()=>toggleFavorite(button.dataset.favorite)));
  body.querySelectorAll("[data-share-token]").forEach(button=>button.addEventListener("click",()=>shareMarketToken(button.dataset.shareToken)));
  $("#marketCount").textContent=marketTab==="favorites"?rows.length+" saved tokens · stored in this browser":marketDataState==="live"?"Showing "+rows.length+" indexed Montra markets":marketDataState==="stale"?"Showing "+rows.length+" cached markets · STALE":"No live market rows · API unavailable";
}
function renderMetrics(stats,status="live",savedAt=null){
  const s=stats?.stats||stats||{};
  const tokens=s.tokens??s.tokensLaunched??s.launches??s.totalTokens??s.total;
  const holders=s.holders??s.totalHolders;
  const swaps=s.swaps??s.trades;
  const vol24=s.volume24hUsd??s.volume24h;
  $("#metricVolume").textContent=usd(vol24);
  $("#metricHolders").textContent=count(holders);
  $("#metricTrades").textContent=count(swaps);
  const foot=document.querySelectorAll(".metric-foot small");
  const label=status==="stale"?"STALE SNAPSHOT":status==="offline"?"UNAVAILABLE":"LIVE API";
  if(foot.length>=4){foot[1].textContent=vol24==null?"NOT SUPPLIED":label;foot[2].textContent=holders==null?"NOT SUPPLIED":label;foot[3].textContent=swaps==null?"NOT SUPPLIED":label;}
  const statsStatus=$("#statsStatus");
  if(statsStatus)statsStatus.textContent=(status==="stale"?"STATS STALE":status==="offline"?"STATS UNAVAILABLE":"STATS LIVE")+(savedAt?" · "+new Date(savedAt).toLocaleTimeString():"");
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
      const result=await fetch("/"+file.replace(/^\//,""),{cache:"no-store"});
      if(!result.ok)throw new Error("Snapshot file unavailable");
      const snapshot=await result.json();
      root.innerHTML=(snapshot.entries||[]).map(row=>'<div class="rank-row"><span class="rank-number">#'+count(row.rank)+'</span><span class="rank-token">'+esc(row.symbol||"—")+'<small>'+esc(row.name||"")+'</small></span><span class="rank-mcap">'+usd(row.marketCapUsd)+'</span><span class="rank-change">'+(row.change24hPct==null?"—":(row.change24hPct>0?"+":"")+Number(row.change24hPct).toFixed(2)+"%")+'</span></div>').join("")
        +'<p class="lookup-result">Captured '+esc(new Date(snapshot.capturedAt).toLocaleString())+'. '+esc(snapshot.methodology||"Dated market snapshot.")+' <a href="https://montramarkets.xyz/" target="_blank" rel="noreferrer">Official Montra ↗</a></p>';
    }
    select.onchange=()=>show(select.value).catch(error=>root.textContent=error.message);
    await show(select.value);
    const badge=document.querySelector("#archive .source-label");if(badge)badge.textContent="SOURCE · DATED MARKET SNAPSHOTS";
  }catch(error){
    root.innerHTML='<div class="empty-state archive-empty"><b>Archive is collecting its first verified snapshot.</b><p>The weekly capture runs automatically on Sunday. Each entry will be saved with its timestamp and source; no backfilled or invented rankings.</p><a href="https://montramarkets.xyz/" target="_blank" rel="noreferrer">View live Montra markets ↗</a></div>';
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
        +'<p class="lookup-result">Dated snapshot · '+esc(new Date(snapshot.capturedAt).toLocaleString())+'. Source: <a href="'+esc(snapshot.source)+'" target="_blank" rel="noreferrer">Montra Season 2 board ↗</a>. This is not a live API feed; rankings and points can change and remain subject to review.</p>';
    })
    .catch(()=>{
      root.innerHTML='<div class="points-row"><span class="wallet-short">Official Season 2 points board</span><a class="points-score" href="https://montramarkets.xyz/airdrop" target="_blank" rel="noreferrer">Open live board ↗</a></div><p class="lookup-result">The public market API does not document a points endpoint. No wallet scores are inferred from trading activity.</p>';
    });
}
function renderFeed(){
  const rows=window.__feed||[];
  const filtered=rows.filter(x=>feedFilter==="all"||x.type===feedFilter);
  $("#feedRows").innerHTML=filtered.length?filtered.map(x=>'<div class="feed-row '+esc(x.type)+'"><span class="feed-icon">'+esc(x.icon)+'</span><div><div class="feed-title">'+esc(x.title)+'</div><div class="feed-desc">'+esc(x.desc)+'</div></div><span class="feed-time">'+esc(x.time)+'</span></div>').join(""):'<div class="empty-state">No verified activity received yet. The feed will update from the live stream or labelled market polling.</div>';
}
function addFeed(item){window.__feed=window.__feed||[];window.__feed.unshift(item);window.__feed=window.__feed.slice(0,40);renderFeed();}
const seenEvents=new Set();
let streamRetryTimer=null,streamRetryCount=0,feedPollTimer=null,feedMode="offline",marketBaseline=new Map();
function setFeedStatus(mode){
  feedMode=mode;const text=mode==="connected"?"CONNECTED":mode==="reconnecting"?"RECONNECTING":mode==="polling"?"POLLING · MARKET DATA":"OFFLINE";
  const status=$("#streamStatus");if(status)status.textContent=text;
  const badge=document.querySelector(".badge-live");if(badge){badge.innerHTML='<i></i> '+text;badge.classList.toggle("is-stale",mode!=="connected");}
  const source=document.querySelector("#activity .panel-bottom .source-label");if(source)source.textContent="FEED · "+text;
}
function emitTrade(t){
  const tx=t.txHash||t.transactionHash||t.transaction_hash||t.id||"";
  const key=window.MontraReliability.eventKey(t);
  if(!key||seenEvents.has(key))return;
  seenEvents.add(key);if(seenEvents.size>1500)seenEvents.delete(seenEvents.values().next().value);
  const buy=!!(t.isBuy??t.is_buy);
  addFeed({type:"market",icon:buy?"↗":"↘",title:(buy?"Buy":"Sell")+" · "+short(t.token||t.tokenAddress),desc:"Wallet "+short(t.sender||t.wallet)+" · tx "+short(tx)+" · block "+(t.block??t.blockNumber??"—"),time:new Date(Number(t.t||t.timestamp)||Date.now()).toLocaleTimeString()});
  window.__liveTradeEvents=(window.__liveTradeEvents||0)+1;
  const liveCount=$("#liveSessionTrades");if(liveCount)liveCount.textContent=count(window.__liveTradeEvents);
}
async function pollMarketChanges(){
  try{
    const payload=await api("/api/tokens?sort=trending&limit=50");
    const rows=tokenList(payload).map(normalize);
    let changes=0;
    for(const token of rows){
      if(!token.address)continue;
      const key=token.address.toLowerCase(),signature=[token.priceUsd,token.price,token.change,token.volume24hUsd,token.volume24h].join("|");
      const previous=marketBaseline.get(key);
      if(previous&&previous!==signature){addFeed({type:"market",icon:"✳",title:"Market update · "+token.symbol,desc:"A new market snapshot reports a change in price or 24h activity. This is not an individual trade event.",time:new Date().toLocaleTimeString()});changes++;}
      marketBaseline.set(key,signature);
    }
    setFeedStatus("polling");
  }catch{setFeedStatus("offline");}
}
function startFeedPolling(){
  if(feedPollTimer||document.hidden||!navigator.onLine)return;
  setFeedStatus("polling");pollMarketChanges();
  feedPollTimer=setInterval(pollMarketChanges,30000);
}
function stopFeedPolling(){if(feedPollTimer){clearInterval(feedPollTimer);feedPollTimer=null;}}
function scheduleStreamRetry(){
  if(streamRetryTimer||document.hidden||!navigator.onLine)return;
  streamRetryCount++;setFeedStatus("reconnecting");
  if(streamRetryCount>=3)startFeedPolling();
  const delay=Math.min(30000,1000*Math.pow(2,Math.min(streamRetryCount-1,5)));
  streamRetryTimer=setTimeout(()=>{streamRetryTimer=null;connectStream();},delay);
}
function connectStream(){
  if(stream||document.hidden||!navigator.onLine||!window.EventSource){if(!window.EventSource)startFeedPolling();return;}
  setFeedStatus("reconnecting");
  const source=new EventSource("/api/stream");stream=source;
  source.onopen=()=>{if(stream!==source)return;streamRetryCount=0;stopFeedPolling();setFeedStatus("connected");};
  const onTrade=e=>{let t;try{t=JSON.parse(e.data)}catch{return;}emitTrade(t);};
  source.addEventListener("trade",onTrade);source.onmessage=onTrade;
  source.onerror=()=>{if(stream!==source)return;source.close();stream=null;setFeedStatus("reconnecting");scheduleStreamRetry();};
}
function stopStream(){
  if(stream){stream.close();stream=null;}if(streamRetryTimer){clearTimeout(streamRetryTimer);streamRetryTimer=null;}stopFeedPolling();setFeedStatus("offline");
}
let refreshInFlight=false;
async function refresh(){
  if(refreshInFlight)return;refreshInFlight=true;
  const btn=$("#refreshBtn");if(btn)btn.disabled=true;
  try{
    const [marketResult,statsResult]=await Promise.allSettled([
      api("/api/tokens?sort=trending&limit=50"),
      api("/api/stats")
    ]);
    let marketStatus="offline",marketMessage="",marketTimestamp=null;
    if(marketResult.status==="fulfilled"){
      try{
        const list=tokenList(marketResult.value);
        if(!list.length)throw new Error("Market API returned an empty token list; preserving the previous snapshot.");
        const normalized=list.map(normalize);
        if(normalized.every(row=>!row.address&&!row.symbol))throw new Error("Market API returned malformed token records.");
        markets=normalized;writeCache("markets",markets);
        const total=toNum(marketResult.value?.total??marketResult.value?.pagination?.total??marketResult.value?.meta?.total);
        $("#metricMarkets").textContent=count(total??list.length);
        const foot=document.querySelectorAll(".metric-foot small")[0];if(foot)foot.textContent=total===null?"LOADED PAGE · TOTAL UNKNOWN":"TOTAL INDEXED";
        marketStatus="live";marketMessage="Market records refreshed successfully through the Radar proxy.";marketTimestamp=Date.now();
      }catch(error){marketMessage=error.message;}
    }else marketMessage=marketResult.reason?.message||"Market request failed.";
    if(marketStatus!=="live"){
      const cached=readCache("markets");
      if(Array.isArray(cached?.value)&&cached.value.length){markets=cached.value;$("#metricMarkets").textContent=count(markets.length);const foot=document.querySelectorAll(".metric-foot small")[0];if(foot)foot.textContent="CACHED ROWS · TOTAL UNKNOWN";marketStatus="stale";marketTimestamp=cached.savedAt;marketMessage=marketMessage+" Showing the last valid market snapshot from "+new Date(cached.savedAt).toLocaleString()+".";}
      else {markets=[];marketStatus="offline";marketMessage=marketMessage+" No cached market snapshot is available.";}
    }
    if(statsResult.status==="fulfilled"&&window.MontraReliability.validStats(statsResult.value)){
      latestStats=statsResult.value;writeCache("stats",latestStats);renderMetrics(latestStats,"live");
    }else{
      const cached=readCache("stats");
      latestStats=window.MontraReliability.validStats(cached?.value)?cached.value:null;
      renderMetrics(latestStats||{},latestStats?"stale":"offline",latestStats?cached.savedAt:null);
    }
    setState(marketStatus,marketMessage,marketTimestamp);
    renderMarkets();
    connectStream();
    const statsFoot=document.querySelectorAll(".metric-foot small")[1];
    if(statsFoot&&statsResult.status!=="fulfilled"&&!readCache("stats"))statsFoot.textContent="STATS UNAVAILABLE";
  }finally{refreshInFlight=false;if(btn)btn.disabled=false;}
}
async function lookupWallet(){
  const input=$("#walletInput").value.trim().toLowerCase(),out=$("#walletResult");
  if(!window.MontraReliability.isAddress(input)){
    out.textContent="Enter a valid EVM wallet address (0x followed by 40 hexadecimal characters).";
    return;
  }
  const button=$("#lookupBtn");if(button)button.disabled=true;
  out.textContent="Checking indexed Montra wallet activity…";
  const read=async route=>{
    try{return await api(route,10000);}catch(error){return {__error:error.message};}
  };
  try{
    const [holdingsResult,tradesResult,launchesResult]=await Promise.all([
      read("/api/wallets/"+input+"/holdings"),
      read("/api/wallets/"+input+"/trades"),
      read("/api/wallets/"+input+"/launches")
    ]);
    const holdings=window.MontraReliability.rows(holdingsResult,"holdings");
    const trades=window.MontraReliability.rows(tradesResult,"trades");
    const launches=window.MontraReliability.rows(launchesResult,"launches");
    const available=[holdings,trades,launches].some(Array.isArray);
    if(!available){
      const details=[holdingsResult,tradesResult,launchesResult].map(x=>x?.__error).filter(Boolean);
      throw new Error(details[0]||"The current Montra API did not return a supported wallet response.");
    }
    const displayRows=(items,kind)=>items.slice(0,5).map(item=>{
      const token=item.symbol||item.tokenSymbol||item.token||item.address||"Montra asset";
      const suffix=kind==="holdings"?(item.balanceFormatted||item.balance||item.amount||"Balance indexed") : kind==="trades"?((item.isBuy??item.is_buy)?"BUY":"SELL")+" · "+(item.t?new Date(Number(item.t)).toLocaleString():"time unavailable"):"Launched";
      return '<div class="points-row"><span class="wallet-short">'+esc(String(token))+'</span><span class="points-score">'+esc(String(suffix))+'</span></div>';
    }).join("");
    const section=(title,items,kind)=>'<div class="wallet-data-group"><b>'+title+' · '+items.length+'</b>'+(items.length?displayRows(items,kind):'<p class="lookup-result">No indexed records returned.</p>')+'</div>';
    out.innerHTML='<div class="lookup-result"><b>Indexed wallet activity</b><br><code>'+esc(input)+'</code><p>Data returned by Montra’s public indexer. Empty sections mean no records were returned for that category; unavailable sections are not treated as zero.</p></div>'
      +(Array.isArray(holdings)?section("Holdings",holdings,"holdings"):'<p class="lookup-result">Holdings unavailable from this API response.</p>')
      +(Array.isArray(trades)?section("Recent trades",trades,"trades"):'<p class="lookup-result">Trade history unavailable from this API response.</p>')
      +(Array.isArray(launches)?section("Launches",launches,"launches"):'<p class="lookup-result">Launch history unavailable from this API response.</p>')
      +'<p class="lookup-result">Source: Montra public API · chain 99901. Points and campaign eligibility remain on the official checker.</p><a href="https://montramarkets.xyz/airdrop" target="_blank" rel="noreferrer">Open Montra points checker ↗</a>';
  }catch(error){
    out.innerHTML='<div class="empty-state"><b>Wallet data could not be verified.</b><p>'+esc(error.message)+'</p><p>The dashboard will not infer wallet holdings or points from general market activity.</p><a href="https://montramarkets.xyz/airdrop" target="_blank" rel="noreferrer">Open official points checker ↗</a></div>';
  }finally{if(button)button.disabled=false;}
}


const X_PULSE_URL="/data/x-pulse.json";
let xPulseTimer=null;
function formatXAge(value){const date=new Date(value);if(!Number.isFinite(date.getTime()))return "TIME UNKNOWN";const minutes=Math.max(0,Math.floor((Date.now()-date.getTime())/60000));return minutes<60?minutes+"m ago":minutes<1440?Math.floor(minutes/60)+"h ago":Math.floor(minutes/1440)+"d ago";}
function renderXPulse(data){
  const root=$("#xPulseFeed");if(!root)return;
  const posts=Array.isArray(data?.posts)?data.posts:[];
  const updated=data?.retrievedAt?new Date(data.retrievedAt):null;
  $("#xScanUpdated").textContent=updated&&Number.isFinite(updated.getTime())?"LAST SCAN · "+updated.toLocaleString():"NO VERIFIED SCAN YET";
  $("#xPostTotal").textContent=posts.length+" POSTS · "+(data?.windowHours||72)+"H WINDOW";
  $("#xScanStatus").textContent=data?.scanMode==="official-account-replies-fallback"?"REPLY FALLBACK":data?.status==="partial"?"PARTIAL SCAN":data?.status==="ok"?"HOURLY SCAN":"SCAN UNAVAILABLE";
  $("#xScanStatus").classList.toggle("x-scan-warning",data?.status!=="ok");
  if(!posts.length){root.innerHTML='<div class="empty-state">'+(data?.message?esc(data.message):"No matching public posts in the current scan window.")+'</div>';return;}
  root.innerHTML=posts.slice(0,30).map(post=>{
    const handle=String(post.handle||"").replace(/^@/,"");
    const author=esc(post.author||handle||"X user");
    const url=validXPostUrl(post.url)?post.url:"https://x.com/"+encodeURIComponent(handle);
    const metrics=[post.replies!=null?count(post.replies)+" replies":null,post.reposts!=null?count(post.reposts)+" reposts":null,post.likes!=null?count(post.likes)+" likes":null].filter(Boolean).join(" · ");
    const context=post.kind==="community-reply"&&post.conversationRoot?'<small class="x-context-label">THREAD ROOT · '+esc(post.conversationRoot.slice(0,115))+(validXPostUrl(post.conversationRootUrl)?' <a href="'+esc(post.conversationRootUrl)+'" target="_blank" rel="noopener noreferrer">open ↗</a>':"")+'</small>':"";
    return '<article class="x-post-card"><div class="x-post-top"><b>'+author+'</b><span>@'+esc(handle||"unknown")+'</span><time>'+esc(formatXAge(post.createdAt))+'</time></div>'+context+'<p>'+esc(post.text||"")+'</p><div class="x-post-bottom"><span>'+esc(metrics||"Public post")+'</span><a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">View on X ↗</a></div></article>';
  }).join("");
}
async function loadXPulse(){
  const root=$("#xPulseFeed");if(!root)return;
  const button=$("#xPulseRefresh");if(button)button.disabled=true;
  try{
    const response=await fetch(X_PULSE_URL+"?v="+Date.now(),{headers:{Accept:"application/json"},cache:"no-store"});
    if(!response.ok)throw new Error("Hourly X scan is not published yet (HTTP "+response.status+").");
    const data=await response.json();
    if(!data||!Array.isArray(data.posts))throw new Error("X scan returned an invalid snapshot.");
    renderXPulse(data);
  }catch(error){
    if(root.querySelector(".empty-state"))root.innerHTML='<div class="empty-state">'+esc(error.message||"X Pulse data is temporarily unavailable.")+'</div>';
    $("#xScanStatus").textContent="SCAN UNAVAILABLE";
  }finally{if(button)button.disabled=false;}
}

const X_POSTS_KEY="montra-radar:x-posts:v1";
function readSavedXPosts(){try{const rows=JSON.parse(localStorage.getItem(X_POSTS_KEY)||"[]");return Array.isArray(rows)?rows.filter(x=>x&&x.url):[];}catch{return [];}}
let savedXPosts=readSavedXPosts();
function validXPostUrl(value){try{const url=new URL(value);return ["x.com","www.x.com","twitter.com","www.twitter.com"].includes(url.hostname)&&/\/status\/\d+/.test(url.pathname);}catch{return false;}}
function renderSavedXPosts(){
  const root=$("#xSavedPosts"),badge=$("#xSavedCount");if(!root)return;
  if(badge)badge.textContent=savedXPosts.length+" SAVED";
  root.innerHTML=savedXPosts.length?savedXPosts.map((post,index)=>'<article class="x-saved-item"><div><b>'+esc(post.topic||"Montra discussion")+'</b><span>'+esc(new Date(post.savedAt).toLocaleString())+'</span><a href="'+esc(post.url)+'" target="_blank" rel="noopener noreferrer">'+esc(post.url)+'</a></div><button type="button" data-remove-x-post="'+index+'" aria-label="Remove saved post">×</button></article>').join(""):'<div class="empty-state">No saved posts yet. Add a useful public X post above.</div>';
  root.querySelectorAll("[data-remove-x-post]").forEach(button=>button.addEventListener("click",()=>{savedXPosts.splice(Number(button.dataset.removeXPost),1);localStorage.setItem(X_POSTS_KEY,JSON.stringify(savedXPosts));renderSavedXPosts();}));
}
function shareMarketToken(address){
  const token=markets.find(item=>String(item.address).toLowerCase()===String(address).toLowerCase());if(!token)return;
  const market=token.priceUsd!==null?"Price $"+price(token.priceUsd):"Montra market";
  const text="Tracking "+token.symbol+" on Montra: "+market+". Explore the market on Montra Radar.";
  const url="https://x.com/intent/post?text="+encodeURIComponent(text)+"&url="+encodeURIComponent("https://montra-radar.vercel.app/#markets");
  window.open(url,"_blank","noopener,noreferrer");
}
function initXPulse(){
  renderSavedXPosts();loadXPulse();xPulseTimer=setInterval(loadXPulse,5*60*1000);
  $("#xPulseRefresh")?.addEventListener("click",loadXPulse);
  $("#xCustomSearch")?.addEventListener("submit",event=>{event.preventDefault();const query=$("#xSearchInput").value.trim();if(!query)return;window.open("https://x.com/search?q="+encodeURIComponent(query)+"&src=typed_query","_blank","noopener,noreferrer");});
  $("#xPostForm")?.addEventListener("submit",event=>{
    event.preventDefault();const input=$("#xPostUrl"),url=input.value.trim(),topic=$("#xPostToken").value.trim();
    if(!validXPostUrl(url)){toast("Enter a public X or Twitter status URL.");return;}
    if(savedXPosts.some(post=>post.url===url)){toast("That post is already in your reading list.");return;}
    savedXPosts.unshift({url,topic,savedAt:Date.now()});savedXPosts=savedXPosts.slice(0,50);
    try{localStorage.setItem(X_POSTS_KEY,JSON.stringify(savedXPosts));}catch{toast("Browser storage is full; post could not be saved.");return;}
    input.value="";$("#xPostToken").value="";renderSavedXPosts();toast("X post saved to your personal reading list.");
  });
}


const CAMPAIGNS_URL="/data/campaigns.json";
let campaignFilter="all",campaignRows=[];
function campaignStatus(campaign){
  if(campaign.status==="announced")return "announced";
  if(campaign.endDate){
    const end=new Date(campaign.endDate+"T23:59:59Z");
    if(Number.isFinite(end.getTime())&&end<Date.now())return "ended";
  }
  return campaign.status==="live"?"live":"upcoming";
}
function renderCampaigns(){
  const root=$("#campaignGrid");if(!root)return;
  const rows=campaignRows.filter(c=>campaignFilter==="all"?(campaignStatus(c)!=="ended"):campaignStatus(c)===campaignFilter);
  const live=campaignRows.filter(c=>campaignStatus(c)==="live").length;
  const countLabel=$("#campaignLiveCount");if(countLabel)countLabel.textContent=live+" live campaign"+(live===1?"":"s")+" · "+campaignRows.length+" tracked";
  if(!rows.length){root.innerHTML='<div class="panel campaign-empty">No '+(campaignFilter==="live"?"live":campaignFilter)+' campaigns are currently listed. Check back after the next verified announcement.</div>';return;}
  root.innerHTML=rows.map(c=>{
    const status=campaignStatus(c),badge=status==="live"?"LIVE NOW":status==="announced"?"ANNOUNCED":"UPCOMING";
    const deadline=c.endDate?"Ends "+new Date(c.endDate+"T00:00:00Z").toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"}):"No announced end date";
    const tags=(c.tags||[]).map(tag=>'<span>'+esc(tag)+'</span>').join("");
    const sourceMeta=c.sourceCheck?.status==="ok"&&c.sourceCheck.fetchedAt
      ?"SOURCE CHECKED · "+new Date(c.sourceCheck.fetchedAt).toLocaleString()+(c.sourceCheck.rulesVersion?" · RULES v"+esc(c.sourceCheck.rulesVersion):"")
      :(c.id==="montra-season-2"?"SOURCE UNAVAILABLE":"CURATED LISTING · VERIFY WITH ORGANIZER");
    return '<article class="campaign-card '+(status==="live"?"campaign-is-live":"")+'"><div class="campaign-card-top"><span class="campaign-ecosystem '+(c.ecosystem==="Elysium"?"elysium":"montra")+'">'+esc(c.ecosystem)+'</span><span class="campaign-status '+status+'">'+badge+'</span></div><div class="campaign-type">'+esc(c.type||"ECOSYSTEM PROGRAMME")+'</div><h3>'+esc(c.title)+'</h3><p class="campaign-description">'+esc(c.description)+'</p><div class="campaign-meta"><span>◷ '+esc(deadline)+'</span><span>↗ '+esc(c.requirement||"See published rules")+'</span></div><div class="campaign-tags">'+tags+'</div><div class="campaign-card-bottom"><span class="campaign-verified">'+esc(sourceMeta)+'</span><a href="'+esc(c.url)+'" target="_blank" rel="noopener noreferrer">'+esc(c.cta||"View campaign")+' ↗</a></div></article>';
  }).join("");
}
async function loadCampaigns(){
  const root=$("#campaignGrid");if(!root)return;
  try{
    const response=await fetch(CAMPAIGNS_URL+"?v="+Date.now(),{headers:{Accept:"application/json"},cache:"no-store"});
    if(!response.ok)throw new Error("Campaign list unavailable (HTTP "+response.status+").");
    const data=await response.json();
    if(!Array.isArray(data.campaigns))throw new Error("Campaign list format is invalid.");
    campaignRows=data.campaigns.filter(c=>c&&c.title&&c.ecosystem&&c.url&&/^https:\/\//i.test(c.url));
    renderCampaigns();
  }catch(error){root.innerHTML='<div class="panel campaign-empty"><b>Campaign feed unavailable.</b><br>'+esc(error.message)+' The rest of Montra Radar is unaffected.</div>';}
}
function initCampaigns(){
  loadCampaigns();
  document.querySelectorAll("[data-campaign-filter]").forEach(button=>button.addEventListener("click",()=>{
    document.querySelectorAll("[data-campaign-filter]").forEach(item=>item.classList.toggle("active",item===button));
    campaignFilter=button.dataset.campaignFilter;renderCampaigns();
  }));
}

function init(){
  initCampaigns();renderArchive();renderPoints();renderFeed();renderMarkets();initXPulse();
  document.querySelectorAll("[data-market-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-market-tab]").forEach(x=>x.classList.toggle("active",x===b));marketTab=b.dataset.marketTab;renderMarkets();}));
  $("#marketSearch").addEventListener("input",renderMarkets);
  document.querySelectorAll("[data-feed-filter]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-feed-filter]").forEach(x=>x.classList.toggle("active",x===b));feedFilter=b.dataset.feedFilter;renderFeed();}));
  $("#lookupBtn").addEventListener("click",lookupWallet);
  $("#walletInput").addEventListener("keydown",e=>{if(e.key==="Enter")lookupWallet();});
  $("#refreshBtn").addEventListener("click",()=>{refresh();toast("Retrying Montra data connection…");});
  $("#menuBtn").addEventListener("click",()=>$(".main-nav").classList.toggle("open"));
  document.querySelectorAll(".nav-link").forEach(a=>a.addEventListener("click",()=>$(".main-nav").classList.remove("open")));
  refresh();pollTimer=setInterval(refresh,API_POLL_MS);
  document.addEventListener("visibilitychange",()=>{if(document.hidden){if(stream){stream.close();stream=null;}if(streamRetryTimer){clearTimeout(streamRetryTimer);streamRetryTimer=null;}stopFeedPolling();setFeedStatus("offline");}else{refresh();connectStream();}});
  window.addEventListener("online",()=>{refresh();connectStream();});
  window.addEventListener("offline",()=>{if(stream){stream.close();stream=null;}stopFeedPolling();setFeedStatus("offline");});
  window.addEventListener("beforeunload",()=>{clearInterval(pollTimer);clearInterval(xPulseTimer);stopStream();});
}
document.addEventListener("DOMContentLoaded",init);

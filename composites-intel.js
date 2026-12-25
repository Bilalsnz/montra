(function (root) {
"use strict";
const API = "https://api.montramarkets.xyz/api/composites";
const SNAPSHOT_KEY = "montra-composites-v2-snapshot";
const WATCH_KEY = "montra-composite-watch-v1";
const MIN_GAP_PCT = 1;
const $ = id => document.getElementById(id);
const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const short = value => value ? String(value).slice(0,6)+"…"+String(value).slice(-4) : "—";
const finite = value => { if (value === null || value === undefined || value === "") return null; const n=Number(value); return Number.isFinite(n) ? n : null; };
const usd = value => { const n=finite(value); return n===null ? "—" : new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(n); };
const pct = value => { const n=finite(value); return n===null ? "—" : (n>0?"+":"")+n.toFixed(2)+"%"; };
const addressKey = value => String(value || "").trim().toLowerCase();
function formatUnits(raw, decimals) {
  if (raw === null || raw === undefined || raw === "") return "—";
  const d = Math.max(0, Math.min(36, Number.isFinite(Number(decimals)) ? Number(decimals) : 18));
  try {
    const s = String(raw);
    if (!/^-?\d+$/.test(s)) return Number(s).toLocaleString(undefined,{maximumFractionDigits:5});
    const negative = s[0] === "-";
    const digits = negative ? s.slice(1) : s;
    if (typeof BigInt === "function") {
      const base = 10n ** BigInt(d);
      const value = BigInt(digits);
      const whole = value / base;
      const fraction = (value % base).toString().padStart(d,"0").slice(0,6).replace(/0+$/,"");
      return (negative?"-":"") + whole.toString() + (fraction ? "."+fraction : "");
    }
    return (Number(s)/Math.pow(10,d)).toLocaleString(undefined,{maximumFractionDigits:5});
  } catch (_) { return "—"; }
}
function parseNative(raw, decimals) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "string" && /^\d+$/.test(raw)) return Number(raw) / Math.pow(10, Number(decimals == null ? 18 : decimals));
  const n=Number(raw);
  return Number.isFinite(n) ? n / (Number(raw)>1e12 ? Math.pow(10,Number(decimals == null ? 18 : decimals)) : 1) : null;
}
function listFrom(payload, keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) if (payload && Array.isArray(payload[key])) return payload[key];
  return [];
}
function nextCursor(payload) {
  if (!payload || typeof payload !== "object") return null;
  const page = payload.pagination || payload.pageInfo || payload.meta || {};
  const raw = payload.nextCursor || payload.next_cursor || payload.next || page.nextCursor || page.next_cursor || page.next || null;
  if (raw && typeof raw === "object") return raw.cursor || raw.after || raw.page || null;
  if (typeof raw === "string" && raw && !/^https?:\/\//i.test(raw)) return raw;
  return null;
}
function normalizeComposite(item) {
  const x = item || {};
  const address = x.address || x.composite || x.contractAddress || x.tokenAddress || "";
  const legs = Array.isArray(x.legs) ? x.legs : Array.isArray(x.assets) ? x.assets : Array.isArray(x.underlyings) ? x.underlyings : [];
  const pool = x.pool && typeof x.pool === "object" ? x.pool : null;
  const value = x.value && typeof x.value === "object" ? x.value : {};
  return Object.assign({}, x, {
    address: String(address),
    name: x.name || x.title || x.symbol || "Unnamed composite",
    symbol: x.symbol || x.ticker || "",
    legs: legs.map(l => Object.assign({},l,{address:l.address || l.tokenAddress || l.asset || l.contract || ""})),
    pool,
    value,
    heldUsd: finite(x.heldUsd != null ? x.heldUsd : x.totalValueUsd),
    holders: finite(x.holders != null ? x.holders : x.holderCount) || 0
  });
}
function normalizeEvent(event) {
  const a=event || {};
  const raw=String(a.kind || a.type || a.event || a.eventName || a.action || "").toLowerCase().replace(/[\s-]+/g,"_");
  let kind = raw;
  if (raw.includes("mint")) kind="mint";
  else if (raw.includes("redeem") || raw.includes("burn")) kind="redeem";
  else if (raw.includes("pool_buy") || raw.includes("zap_buy") || raw==="buy") kind="buy";
  else if (raw.includes("pool_sell") || raw.includes("zap_sell") || raw==="sell") kind="sell";
  else if (raw.includes("add") || raw.includes("deposit")) kind="add";
  else if (raw.includes("remove") || raw.includes("withdraw")) kind="remove";
  else if (raw.includes("harvest") || raw.includes("claim")) kind="harvest";
  else if (raw.includes("creat") || raw.includes("launch")) kind="create";
  const timestamp = a.t || a.timestamp || a.createdAt || a.blockTimestamp || a.time || null;
  const amountList = Array.isArray(a.amounts) ? a.amounts : Array.isArray(a.tokens) ? a.tokens : [];
  return Object.assign({},a,{
    kind,
    t: timestamp,
    composite: a.composite || a.compositeAddress || a.address || "",
    symbol: a.symbol || a.compositeSymbol || "",
    txHash: a.txHash || a.transactionHash || a.hash || "",
    account: a.account || a.from || a.user || a.owner || "",
    to: a.to || a.receiver || "",
    amounts: amountList
  });
}
function formatTimestamp(raw) {
  if (raw === null || raw === undefined || raw === "") return "timestamp unavailable";
  const seconds=eventSeconds({t:raw});
  if (seconds===null) return String(raw);
  const date=new Date(seconds*1000);
  return Number.isNaN(date.getTime()) ? String(raw) : date.toLocaleString();
}
function eventSeconds(event) {
  const raw=event && (event.t || event.timestamp);
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" || /^\d+(\.\d+)?$/.test(String(raw))) {
    const n=Number(raw); return n > 1e12 ? n/1000 : n;
  }
  const parsed=Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed/1000;
}
function gapPct(item) {
  const b=item && item.pool ? finite(item.pool.premiumBps) : null;
  return b===null ? null : b/100;
}
function depthHype(item) {
  const raw=item && item.pool ? item.pool.depthHype : null;
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "string" && /^\d+$/.test(raw)) return Number(raw)/1e18;
  const n=Number(raw);
  if (!Number.isFinite(n)) return null;
  return n > 1e12 ? n/1e18 : n;
}
function classifyOpportunity(item, config, now) {
  const gap=gapPct(item);
  const depth=depthHype(item);
  const minDepth=finite(config && config.minPoolDepthHype);
  const value=item && item.value || {};
  const flags=[];
  if (item && item.nameShared) flags.push("Shared name");
  if (item && item.stranded) flags.push("Stranded assets");
  if (item && item.inKindOnly) flags.push("In-kind only");
  if (value.trusted === false || item && item.untrusted) flags.push("Untrusted valuation");
  if (value.usd == null || item && item.unpriced) flags.push("Unpriced");
  const stamp=value.at || value.timestamp || item && item.updatedAt;
  const stampMs=stamp ? (eventSeconds({t:stamp})||0)*1000 : 0;
  if (!stampMs || (now || Date.now())-stampMs > 6*60*60*1000) flags.push("Stale / missing timestamp");
  if (depth === null || depth <= 0) flags.push("No pool depth");
  else if (minDepth !== null && depth < minDepth) flags.push("Below minimum depth");
  if (gap === null) return {status:"no-pool",label:"No pool comparison",gap,depth,flags};
  if (flags.includes("No pool depth") || flags.includes("Below minimum depth")) return {status:"insufficient-depth",label:"Insufficient pool depth",gap,depth,flags};
  if (flags.some(f=>["Shared name","Stranded assets","Untrusted valuation","Unpriced","Stale / missing timestamp"].includes(f))) return {status:"verify",label:"Needs verification",gap,depth,flags};
  if (Math.abs(gap) >= MIN_GAP_PCT) return {status:"qualifying",label:"Qualifying gap",gap,depth,flags};
  if (Math.abs(gap) >= 0.05) return {status:"near",label:"Near threshold",gap,depth,flags};
  return {status:"no-gap",label:"No material gap",gap,depth,flags};
}
function aggregateBaskets(items) {
  const assets=new Map();
  const perComposite=[];
  for (const item of items) {
    const seen=new Set();
    const legs=Array.isArray(item.legs)?item.legs:[];
    let top=0, sum=0;
    for (const leg of legs) {
      const key=addressKey(leg.address) || ("symbol:"+String(leg.symbol||leg.name||"unknown").toLowerCase());
      const weight=finite(leg.weightBps)===null ? finite(leg.weight) : finite(leg.weightBps)/10000;
      const w=weight===null?0:(weight>1?weight/100:weight);
      top=Math.max(top,w); sum+=w;
      if (!assets.has(key)) assets.set(key,{key,address:leg.address||"",symbol:leg.symbol||leg.name||short(leg.address),count:0,totalWeight:0,weights:[]});
      const row=assets.get(key);
      if (!seen.has(key)) { row.count++; seen.add(key); }
      row.totalWeight+=w; row.weights.push(w);
    }
    const normalized=legs.length ? legs.map(l=>{const w=finite(l.weightBps)===null?finite(l.weight):finite(l.weightBps)/10000;return w===null?0:(w>1?w/100:w);}) : [];
    const squares=normalized.reduce((s,w)=>s+w*w,0);
    perComposite.push({address:item.address,name:item.name,symbol:item.symbol,legCount:legs.length,topWeight:top,hhi:squares,concentration:top>=0.8?"Highly concentrated":top>=0.5?"Concentrated":"Diversified"});
  }
  return {assets:Array.from(assets.values()).map(a=>Object.assign(a,{averageWeight:a.weights.length?a.weights.reduce((s,w)=>s+w,0)/a.weights.length:0})).sort((a,b)=>b.count-a.count || b.totalWeight-a.totalWeight),perComposite};
}
function extractPayloadList(payload, keys) { return listFrom(payload,keys); }
async function fetchJson(path, signal) {
  const response=await fetch(API+path,{headers:{accept:"application/json"},signal});
  if (!response.ok) throw new Error("Montra API "+response.status+" for "+path);
  return response.json();
}
async function fetchAll(path, keys, signal, maxPages) {
  const results=[]; let cursor=null; const seen=new Set(); let totals=null;
  for(let page=0;page<(maxPages||12);page++){
    const separator=path.includes("?")?"&":"?";
    const url=path+(cursor ? separator+"cursor="+encodeURIComponent(cursor) : "");
    const payload=await fetchJson(url,signal);
    if(page===0) totals=payload && payload.totals ? payload.totals : null;
    results.push.apply(results,extractPayloadList(payload,keys));
    const next=nextCursor(payload);
    if(!next || seen.has(String(next))) break;
    seen.add(String(next)); cursor=String(next);
  }
  results.totals=totals;
  return results;
}
function readSnapshot() { try { const raw=localStorage.getItem(SNAPSHOT_KEY); return raw?JSON.parse(raw):null; } catch (_) { return null; } }
function writeSnapshot(data) { try { localStorage.setItem(SNAPSHOT_KEY,JSON.stringify({savedAt:Date.now(),data})); } catch (_) {} }
function addStyles() {
  if ($("compositeV2Styles")) return;
  const style=document.createElement("style"); style.id="compositeV2Styles";
  style.textContent=".detail-trigger{margin-top:10px;background:#26153a;color:#f7f1ff;border:1px solid #70459a;border-radius:9px;padding:8px 11px;cursor:pointer}.detail-backdrop{position:fixed;inset:0;background:#05030bcc;z-index:90;display:none;align-items:stretch;justify-content:flex-end}.detail-backdrop.open{display:flex}.detail-panel{width:min(760px,100%);height:100%;overflow:auto;background:#100c19;border-left:1px solid #49345f;padding:22px;box-shadow:-20px 0 70px #0009}.detail-head{display:flex;justify-content:space-between;gap:14px;align-items:flex-start}.detail-close{background:#241632;color:#fff;border:1px solid #60447a;border-radius:9px;padding:8px 12px}.detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:18px 0}.detail-box{background:#171122;border:1px solid #3b2b50;border-radius:12px;padding:13px;min-height:108px}.detail-box small{display:block;color:#a99bb9;font-size:10px;text-transform:uppercase;letter-spacing:.08em}.detail-box strong{display:block;font-size:19px;margin:7px 0}.detail-box p{color:#a99bb9;font-size:12px;margin:0}.detail-section{margin-top:22px}.detail-section h3{font-size:16px}.detail-list{display:grid;gap:7px}.detail-row{display:flex;justify-content:space-between;gap:12px;background:#171122;border:1px solid #302346;border-radius:9px;padding:9px;font-size:12px}.chart-wrap{background:#171122;border:1px solid #302346;border-radius:12px;padding:12px;overflow:hidden}.chart-wrap svg{width:100%;height:auto;display:block}.detail-muted{color:#a99bb9;font-size:12px}@media(max-width:560px){.detail-grid{grid-template-columns:1fr 1fr}.detail-panel{padding:16px}.detail-row{flex-direction:column}}";
  document.head.appendChild(style);
}
function ensureDrawer() {
  if ($("compositeDetail")) return;
  const el=document.createElement("div"); el.id="compositeDetail"; el.className="detail-backdrop"; el.setAttribute("role","dialog"); el.setAttribute("aria-modal","true"); el.setAttribute("aria-label","Composite details");
  el.innerHTML='<section class="detail-panel"><div class="detail-head"><div><div class="eyebrow">COMPOSITE INTELLIGENCE</div><h2 id="detailTitle">Loading…</h2><p id="detailSub" class="detail-muted"></p></div><button class="detail-close" id="detailClose" type="button">Close ✕</button></div><div id="detailBody"></div></section>';
  document.body.appendChild(el);
  el.addEventListener("click",e=>{if(e.target===el)closeDrawer();});
  $("detailClose").addEventListener("click",closeDrawer);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")closeDrawer();});
}
function closeDrawer(){const el=$("compositeDetail");if(el)el.classList.remove("open");}
function miniChart(series) {
  const points=listFrom(series,["series","points","candles","data"]).map(p=>({x:finite(p.t||p.timestamp||p.time),y:finite(p.value||p.price||p.close)})).filter(p=>p.y!==null);
  if(points.length<2)return '<p class="detail-muted">Historical series is not available for this composite.</p>';
  const vals=points.map(p=>p.y), min=Math.min.apply(null,vals), max=Math.max.apply(null,vals), span=max-min||1;
  const coords=vals.map((v,i)=>[12+i*(276/(vals.length-1)),88-((v-min)/span)*74]);
  const path=coords.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" ");
  return '<div class="chart-wrap"><svg viewBox="0 0 300 100" role="img" aria-label="Historical composite price chart"><path d="'+path+'" fill="none" stroke="#b66cff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="98" fill="#a99bb9" font-size="8">'+esc(min.toPrecision(4))+'</text><text x="288" y="98" fill="#a99bb9" font-size="8" text-anchor="end">'+esc(max.toPrecision(4))+'</text></svg></div>';
}
async function openDetail(item) {
  ensureDrawer(); const drawer=$("compositeDetail"); drawer.classList.add("open");
  $("detailTitle").textContent=item.name||item.symbol||"Composite";
  $("detailSub").textContent=(item.symbol||"")+" · "+item.address;
  $("detailBody").innerHTML='<p class="detail-muted">Loading detail, historical series and holders…</p>';
  const encoded=encodeURIComponent(item.address);
  const requests=[
    fetchJson("/"+encoded).catch(()=>null),
    fetchJson("/"+encoded+"/series").catch(()=>null),
    fetchJson("/"+encoded+"/holders").catch(()=>null),
    fetchJson("/"+encoded+"/candles").catch(()=>null),
    fetchJson("/"+encoded+"/activity?limit=30").catch(()=>null)
  ];
  const results=await Promise.all(requests);
  if(!drawer.classList.contains("open")) return;
  const detail=results[0] && (results[0].composite||results[0].data||results[0]) || item;
  const value=detail.value||item.value||{}, pool=detail.pool||item.pool||{};
  const holders=extractPayloadList(results[2],["holders","items","data"]);
  const events=extractPayloadList(results[4],["activity","events","items","data"]).map(normalizeEvent);
  const chart=miniChart(results[1]||results[3]);
  const depth=depthHype(Object.assign({},item,{pool}));
  const gap=gapPct(Object.assign({},item,{pool}));
  const integrity=classifyOpportunity(item,stateConfig,Date.now());
  const topLegs=(detail.legs||item.legs||[]).slice().sort((a,b)=>(finite(b.weightBps)||0)-(finite(a.weightBps)||0));
  $("detailBody").innerHTML=
    '<div class="detail-grid">'+
      '<div class="detail-box"><small>Data reliability</small><strong>'+(value.trusted===true?"Trusted": "Needs verification")+'</strong><p>'+(integrity.flags.length?esc(integrity.flags.join(" · ")):"Timestamp and trust checks passed")+'</p></div>'+
      '<div class="detail-box"><small>Market liquidity</small><strong>'+(depth===null?"Unavailable":depth.toFixed(4)+" HYPE")+'</strong><p>Pool gap '+pct(gap)+' · minimum depth '+(finite(stateConfig.minPoolDepthHype)===null?"not published":stateConfig.minPoolDepthHype+" HYPE")+'</p></div>'+
      '<div class="detail-box"><small>Basket composition</small><strong>'+topLegs.length+' assets</strong><p>'+(item.inKindOnly?"In-kind redemption only":"Check mint / redeem conditions")+'</p></div>'+
      '<div class="detail-box"><small>Holder coverage</small><strong>'+((holders.length)||finite(detail.holders)||finite(item.holders)||"—")+'</strong><p>'+(holders.length?"Holder records returned by indexer":"Holder endpoint returned no records")+'</p></div>'+
    '</div>'+
    '<section class="detail-section"><h3>Historical value</h3>'+chart+'</section>'+
    '<section class="detail-section"><h3>Underlying assets</h3><div class="detail-list">'+(topLegs.length?topLegs.map(l=>'<div class="detail-row"><span>'+esc(l.symbol||short(l.address))+' <span class="detail-muted">'+esc(short(l.address))+'</span></span><b>'+((finite(l.weightBps)===null)?"—":(finite(l.weightBps)/100).toFixed(2)+"%")+'</b></div>').join(""):'<p class="detail-muted">No basket legs returned.</p>')+'</div></section>'+
    '<section class="detail-section"><h3>Recent event timeline</h3><div class="detail-list">'+(events.length?events.slice(0,15).map(e=>'<div class="detail-row"><span>'+esc(e.kind.toUpperCase())+' · '+esc(e.symbol||short(e.composite))+'</span><span>'+esc(e.t||"Time unavailable")+'</span></div>').join(""):'<p class="detail-muted">No detail activity returned.</p>')+'</div></section>';
}
function watched() { try { return JSON.parse(localStorage.getItem(WATCH_KEY)||"[]"); } catch (_) { return []; } }
function saveWatched(value) { try { localStorage.setItem(WATCH_KEY,JSON.stringify(value)); } catch (_) {} }
function renderCard(item) {
  const v=item.value||{}, p=item.pool||{}, gap=gapPct(item), depth=depthHype(item), legs=item.legs||[];
  const state=classifyOpportunity(item,stateConfig,Date.now());
  const direction=gap===null?"No pool comparison":gap>0?"Premium · basket → mint → sell shares":gap<0?"Discount · buy shares → redeem basket":"At basket value";
  const key=addressKey(item.address), isWatched=watched().includes(key);
  return '<article class="card"><div class="row"><div><div class="name">'+esc(item.name)+'</div><div class="symbol">'+esc(item.symbol)+' · '+esc(short(item.address))+'</div></div><span class="pill">'+Number(item.holders||0).toLocaleString()+' holders</span></div>'+
    '<div class="value">'+usd(v.usd)+' <span class="muted" style="font-size:12px">/ share</span></div>'+
    '<div class="muted" style="font-size:11px">Basket value · '+(v.trusted===true?"trusted":"untrusted / indicative")+' · '+esc(formatTimestamp(v.at||v.timestamp||item.updatedAt))+'</div>'+
    '<div class="metrics"><div class="metric"><small>24H VALUE CHANGE</small><b class="'+((finite(v.change24hPct)||0)>=0?"good":"bad")+'">'+pct(v.change24hPct)+'</b></div><div class="metric"><small>POOL PREMIUM / DISCOUNT</small><b class="'+(gap===null?"":gap>0?"good":"bad")+'">'+pct(gap)+'</b></div><div class="metric"><small>POOL PRICE (HYPE)</small><b>'+(finite(p.price)===null?"No pool":Number(p.price).toFixed(5))+'</b></div><div class="metric"><small>TOTAL VALUE HELD</small><b>'+usd(item.heldUsd)+'</b></div></div>'+
    '<div class="signal '+(gap===null?"neutral":gap>0?"premium":"discount")+'">'+esc(direction)+(gap===null?"":" · "+Math.abs(gap).toFixed(2)+"% gap")+' · depth '+(depth===null?"—":depth.toFixed(4)+" HYPE")+'</div>'+
    '<div class="legs"><div class="row"><b>Underlying basket</b><span class="muted">'+legs.length+' assets</span></div>'+
    (legs.slice(0,5).map(l=>'<div class="leg"><span>'+esc(l.symbol||short(l.address))+'</span><b>'+(finite(l.weightBps)===null?"—":(finite(l.weightBps)/100).toFixed(2)+"%")+'</b></div>').join("")||'<p class="muted">No core holdings returned.</p>')+
    (legs.length>5?'<p class="muted">+'+(legs.length-5)+' more assets</p>':"")+
    '</div><div class="row" style="margin-top:12px"><a class="symbol" href="https://composites.montramarkets.xyz/c/'+encodeURIComponent(item.address)+'" target="_blank" rel="noreferrer">Open official composite ↗</a><span class="muted" style="font-size:11px">'+(item.byMontra?"Montra-created":"Community-created")+(item.inKindOnly?" · in-kind only":"")+'</span></div>'+
    '<button class="detail-trigger" type="button" data-detail="'+esc(item.address)+'">Open intelligence detail ↗</button>'+
    '<button class="watch-btn '+(isWatched?"active":"")+'" type="button" data-watch="'+esc(item.address)+'">'+(isWatched?"★ Watching":"☆ Watch this composite")+'</button>'+
    '<div class="signal-list">'+state.flags.map(f=>'<span class="tag">'+esc(f)+'</span>').join("")+'</div></article>';
}
let rows=[],activity=[],stateConfig={},loadSequence=0,refreshTimer=null,lastAlertAt={};
function updateWatchCount() {
  const count=watched().length;
  const el=$("watchCount");
  if(el) el.textContent=count+" composites watched";
}
function notifyWatchedOpportunities() {
  updateWatchCount();
  if (!("Notification" in root) || Notification.permission !== "granted") return;
  const threshold=finite($("alertThreshold") && $("alertThreshold").value) || 5;
  const watchSet=new Set(watched());
  const now=Date.now();
  for (const item of rows) {
    const key=addressKey(item.address), gap=gapPct(item);
    if (!watchSet.has(key) || gap===null || Math.abs(gap)<threshold) continue;
    const signal=classifyOpportunity(item,stateConfig,now);
    if (signal.status!=="qualifying") continue;
    if (lastAlertAt[key] && now-lastAlertAt[key]<60*60*1000) continue;
    try {
      new Notification("Montra Radar · "+(item.symbol||item.name), {
        body:Math.abs(gap).toFixed(2)+"% "+(gap>0?"premium":"discount")+" · "+(signal.depth===null?"depth unavailable":signal.depth.toFixed(3)+" HYPE depth")+". Verify execution costs before acting."
      });
      lastAlertAt[key]=now;
    } catch (_) {}
  }
}
function renderOpportunities() {
  const classified=rows.map(item=>({item,signal:classifyOpportunity(item,stateConfig,Date.now())}));
  const order={"qualifying":0,"near":1,"verify":2,"insufficient-depth":3,"no-pool":4,"no-gap":5};
  classified.sort((a,b)=>(order[a.signal.status]??9)-(order[b.signal.status]??9)||Math.abs(b.signal.gap||0)-Math.abs(a.signal.gap||0));
  const visible=classified.filter(x=>["qualifying","near","verify","insufficient-depth","no-pool"].includes(x.signal.status)).slice(0,12);
  const minDepth=finite(stateConfig.minPoolDepthHype);
  $("opportunities").innerHTML=visible.length?visible.map(({item,signal})=>'<article class="opportunity"><div class="score">'+esc(signal.label)+'</div><h3>'+esc(item.name)+'</h3><strong class="'+(signal.gap>0?"good":signal.gap<0?"bad":"")+'">'+pct(signal.gap)+'</strong><p>Pool gap vs basket value per share. Basket '+usd(item.value&&item.value.usd)+'.</p><div class="signal-list">'+signal.flags.concat([signal.depth===null?"Depth unavailable":"Depth "+signal.depth.toFixed(4)+" HYPE",minDepth===null?"Minimum depth not published":"Minimum "+minDepth+" HYPE"]).map(f=>'<span class="tag">'+esc(f)+'</span>').join("")+'</div><p>'+(signal.gap>0?"Premium research: compare basket acquisition and mint costs with the share pool.":signal.gap<0?"Discount research: verify redemption eligibility and realizable value of received assets.":"No reliable pool comparison is available.")+' Execution costs, slippage and restrictions can erase any apparent gap.</p></article>').join(""):'<div class="empty">No composites are currently eligible for opportunity classification.</div>';
}
function renderBasketIntel() {
  const intel=aggregateBaskets(rows), top=intel.assets.slice(0,10);
  const summaries=intel.perComposite.slice().sort((a,b)=>b.topWeight-a.topWeight).slice(0,4);
  $("basketIntel").innerHTML=
    '<div class="intel-card"><p>Unique underlying contracts</p><strong>'+intel.assets.length+'</strong><h3>Address-level coverage</h3><p>Assets are grouped by contract address, not ticker symbol.</p></div>'+
    '<div class="intel-card"><p>Composite baskets inspected</p><strong>'+rows.length+'</strong><h3>Basket coverage</h3><p>Each basket is evaluated independently for concentration.</p></div>'+
    top.map(a=>'<div class="intel-card"><p>Most represented asset · '+a.count+' baskets</p><h3>'+esc(a.symbol)+'</h3><strong>'+a.count+' / '+rows.length+'</strong><p>Average allocation '+(a.averageWeight*100).toFixed(2)+'% · summed weight across all baskets '+(a.totalWeight*100).toFixed(2)+'%; not a single-basket allocation.</p></div>').join("")+
    (summaries.length?'<div class="intel-card"><p>Highest single-asset concentration</p><strong>'+(summaries[0].topWeight*100).toFixed(1)+'%</strong><h3>'+esc(summaries[0].name)+'</h3><p>'+esc(summaries[0].concentration)+' · '+summaries[0].legCount+' underlying assets.</p></div>':"");
}
function filteredActivity() {
  const kind=$("activityKind").value, hours=Number($("activityWindow").value||0), now=Date.now()/1000;
  return activity.filter(a=>{
    if(kind!=="all" && a.kind!==kind) return false;
    const t=eventSeconds(a);
    if(hours && t!==null && (now-t)>hours*3600) return false;
    return true;
  });
}
function renderActivity() {
  const all=filteredActivity(), counts={};
  all.forEach(a=>{counts[a.kind]=(counts[a.kind]||0)+1;});
  const known=["mint","redeem","buy","sell","add","remove","harvest"];
  const otherCount=all.filter(a=>!known.includes(a.kind)).length;
  const cards=[["Mints",counts.mint||0],["Redeems",counts.redeem||0],["Pool buys",counts.buy||0],["Pool sells",counts.sell||0],["Liquidity adds",counts.add||0],["Liquidity removals",counts.remove||0],["Harvests",counts.harvest||0],["Other indexed events",otherCount]];
  $("activityIntel").innerHTML=cards.map(c=>'<div class="intel-card"><p>Filtered activity</p><strong>'+c[1]+'</strong><h3>'+c[0]+'</h3></div>').join("");
  $("activity").innerHTML=all.length?all.slice(0,50).map(a=>{
    const amount=(a.amounts||[]).map(z=>esc(z.symbol||short(z.address))+": "+formatUnits(z.amount,z.decimals)).join(" · ");
    const hype=a.hypeAmount!=null?formatUnits(a.hypeAmount,18)+" HYPE":a.hype!=null?((typeof a.hype==="string"&&/^\d+$/.test(a.hype))||Number(a.hype)>1e12?formatUnits(a.hype,18):String(a.hype))+" HYPE":"";
    const title={mint:"MINTED",redeem:"REDEEMED",buy:"POOL BUY",sell:"POOL SELL",create:"CREATED",add:"LIQUIDITY ADD",remove:"LIQUIDITY REMOVE",harvest:"HARVEST"}[a.kind]||a.kind.toUpperCase();
    const time=formatTimestamp(a.t);
    return '<article class="activity"><div class="kind">'+esc(title)+'</div><div><p><b>'+esc(a.symbol||short(a.composite))+'</b> · '+(a.shares==null?"":formatUnits(a.shares,18)+" shares")+'</p><small>'+esc(short(a.account))+' → '+esc(short(a.to))+' · '+esc(amount||hype||"event")+' · '+esc(time)+' · block '+esc(a.block)+'</small></div><a href="https://explorer.elysium.kinetiq.xyz/tx/'+encodeURIComponent(a.txHash||"")+'" target="_blank" rel="noreferrer">TX ↗</a></article>';
  }).join(""):'<div class="empty">No activity matches the selected kind and time window.</div>';
  $("activityStatus").textContent=all.length+" matching events · summaries reflect the selected filters · "+new Date().toLocaleTimeString();
  const note=document.getElementById("activityNote");
  if(note) note.textContent="A single transaction can emit multiple indexed events (for example, a redeem and its associated pool trade). Counts represent event records, not unique transactions.";
}
function render() {
  const query=$("search").value.toLowerCase().trim();
  let list=rows.filter(x=>[x.name,x.symbol,x.address,...x.legs.map(l=>l.symbol+" "+l.address)].join(" ").toLowerCase().includes(query));
  const sort=$("sort").value;
  if(sort==="gap") list.sort((a,b)=>Math.abs(gapPct(b)||0)-Math.abs(gapPct(a)||0));
  if(sort==="held") list.sort((a,b)=>(b.heldUsd||0)-(a.heldUsd||0));
  if(sort==="holders") list.sort((a,b)=>(b.holders||0)-(a.holders||0));
  if(sort==="volume") list.sort((a,b)=>(finite(b.pool&&b.pool.volume24hHype)||0)-(finite(a.pool&&a.pool.volume24hHype)||0));
  if(sort==="change") list.sort((a,b)=>(finite(b.value&&b.value.change24hPct)||0)-(finite(a.value&&a.value.change24hPct)||0));
  if(sort==="new") list.sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
  if($("show").value==="priced") list=list.filter(x=>finite(x.value&&x.value.usd)!==null);
  $("grid").innerHTML=list.length?list.map(renderCard).join(""):'<div class="empty">No composites match. Try another name, ticker or address.</div>';
  $("status").textContent=list.length+" composites shown · "+(isStale?"last successful snapshot · stale":"live indexer data")+" · refreshed "+new Date(lastSuccessAt||Date.now()).toLocaleTimeString();
  renderOpportunities();renderBasketIntel();renderActivity();
}
let isStale=false,lastSuccessAt=0;
function updateStats(data,cfg) {
  $("total").textContent=(data.totals&&data.totals.composites)!=null?data.totals.composites:rows.length;
  $("priced").textContent=(data.totals&&data.totals.priced)!=null?data.totals.priced:rows.filter(x=>finite(x.value&&x.value.usd)!==null).length;
  $("held").textContent=usd(data.totals&&data.totals.heldUsd);
  $("state").textContent=isStale?"STALE":(cfg.state||"LIVE");
}
async function load() {
  const seq=++loadSequence;
  if(refreshTimer) clearTimeout(refreshTimer);
  $("status").textContent="Refreshing Montra composite index…";
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),18000);
  try {
    const [cfg,dataRows,events]=await Promise.all([
      fetchJson("/config",controller.signal),
      fetchAll("?sort=held&show="+$("show").value+"&limit=100",["composites","items","data"],controller.signal,12),
      fetchAll("/activity?limit=100",["activity","events","items","data"],controller.signal,8)
    ]);
    if(seq!==loadSequence) return;
    stateConfig=cfg||{};
    rows=dataRows.map(normalizeComposite).filter(x=>x.address);
    activity=events.map(normalizeEvent).filter(a=>a.kind);
    const data={totals:dataRows.totals||cfg.totals||{},composites:rows,activity:activity};
    writeSnapshot(data);
    isStale=false;lastSuccessAt=Date.now();
    updateStats(data,cfg);render();
  } catch(error) {
    if(seq!==loadSequence) return;
    const saved=readSnapshot();
    if(saved&&saved.data) {
      rows=(saved.data.composites||[]).map(normalizeComposite);
      activity=(saved.data.activity||[]).map(normalizeEvent);
      isStale=true;lastSuccessAt=saved.savedAt||0;
      updateStats(saved.data,stateConfig);render();
      $("status").textContent="Montra is unavailable; showing the last successful snapshot from "+new Date(lastSuccessAt).toLocaleString()+".";
    } else {
      $("status").textContent="Live composite data unavailable: "+error.message;
      $("grid").innerHTML='<div class="empty">The Montra API did not respond. No sample data is displayed. Try refresh shortly.</div>';
      $("activityStatus").textContent="Activity feed unavailable.";
    }
  } finally {
    clearTimeout(timeout);
    if(seq===loadSequence) refreshTimer=setTimeout(load,30000);
  }
}
function init() {
  if(!$("grid")) return;
  addStyles();ensureDrawer();
  $("search").addEventListener("input",render);
  $("sort").addEventListener("change",render);
  $("show").addEventListener("change",load);
  $("refresh").addEventListener("click",load);
  $("activityKind").addEventListener("change",renderActivity);
  $("activityWindow").addEventListener("change",renderActivity);
  $("alertThreshold").addEventListener("change",()=>{updateWatchCount();notifyWatchedOpportunities();});
  $("grid").addEventListener("click",e=>{
    const detail=e.target.closest("[data-detail]"), watch=e.target.closest("[data-watch]");
    if(detail){const item=rows.find(x=>addressKey(x.address)===addressKey(detail.dataset.detail));if(item)openDetail(item);}
    if(watch){const key=addressKey(watch.dataset.watch),current=watched();saveWatched(current.includes(key)?current.filter(x=>x!==key):current.concat(key));render();updateWatchCount();}
  });
  $("opportunities").addEventListener("click",e=>{
    const button=e.target.closest("[data-detail]");
    if(button){const item=rows.find(x=>addressKey(x.address)===addressKey(button.dataset.detail));if(item)openDetail(item);}
  });
  $("enableAlerts").addEventListener("click",async()=>{
    if(!("Notification" in root)){ $("alertStatus").textContent="Browser notifications are not supported.";return; }
    const permission=await Notification.requestPermission();
    $("alertStatus").textContent=permission==="granted"?"Browser alerts enabled while this page is open.":"Notification permission was not granted.";
    if(permission==="granted") notifyWatchedOpportunities();
  });
  load();
}
const api={formatUnits,parseNative,normalizeComposite,normalizeEvent,eventSeconds,formatTimestamp,gapPct,depthHype,classifyOpportunity,aggregateBaskets,nextCursor};
if(typeof module!=="undefined"&&module.exports) module.exports=api;
if(root&&root.document) { if(root.document.readyState==="loading") root.document.addEventListener("DOMContentLoaded",init); else init(); }
})(typeof window!=="undefined"?window:globalThis);

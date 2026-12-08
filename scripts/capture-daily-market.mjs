import { mkdir, readFile, writeFile } from "node:fs/promises";

const site = process.env.SITE_URL || "https://montra-radar.vercel.app";
const DAY_MS = 86400000;
const now = new Date();
const periodDate = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-DAY_MS).toISOString().slice(0,10);

async function get(pathname, params = {}) {
  const url = new URL("/api/montra",site);
  url.searchParams.set("path",pathname);
  for (const [key,value] of Object.entries(params)) url.searchParams.set(key,String(value));
  const response = await fetch(url,{headers:{accept:"application/json"}});
  if (!response.ok) throw new Error(pathname+" returned HTTP "+response.status);
  const envelope = await response.json();
  if (!envelope || !envelope.data) throw new Error(pathname+" returned no data envelope");
  return envelope.data;
}

const file = "data/daily-market/"+periodDate+".json";
await mkdir("data/daily-market",{recursive:true});
try {
  await readFile(file,"utf8");
  console.log("Daily market snapshot for "+periodDate+" already exists; preserving first capture.");
  process.exit(0);
} catch {}

const tokenPayload = await get("/api/tokens",{sort:"trending",limit:50});
const tokens = Array.isArray(tokenPayload) ? tokenPayload : tokenPayload.tokens ?? tokenPayload.data ?? tokenPayload.items;
if (!Array.isArray(tokens) || tokens.length < 10) throw new Error("Refusing to archive: fewer than 10 identifiable market records.");
let stats = null;
try { stats = await get("/api/stats"); } catch (error) { console.log("Stats snapshot unavailable: "+error.message); }

const seen = new Set();
const entries = [];
for (const token of tokens) {
  if (!token || typeof token !== "object" || Array.isArray(token)) continue;
  const address = token.address ?? token.token ?? null;
  const symbol = typeof token.symbol === "string" ? token.symbol.trim() : "";
  const key = String(address || symbol).toLowerCase();
  if (!key || seen.has(key)) continue;
  seen.add(key);
  entries.push({
    address,symbol,name:token.name ?? symbol ?? null,
    priceUsd:token.priceUsd ?? null,marketCapUsd:token.marketCapUsd ?? null,
    volume24hUsd:token.volume24hUsd ?? null,change24hPct:token.change24hPct ?? null,
    holders:token.holders ?? null,rank:entries.length+1
  });
}
if (entries.length < 10) throw new Error("Refusing to archive: fewer than 10 distinct token records.");
const snapshot = {
  periodDate,capturedAt:now.toISOString(),captureWindow:"Shortly after 00:00 UTC, following the period date",
  source:"Montra Radar proxy → Montra public API",
  methodology:"Top 50 in the public API trending order at capture time. This is a daily point-in-time snapshot; 24h fields remain rolling-window API values, not exact UTC-day totals.",
  chainId:99901,stats,tokens:entries
};
await writeFile(file,JSON.stringify(snapshot,null,2)+"\n");
console.log("Captured "+entries.length+" market records for "+periodDate+".");

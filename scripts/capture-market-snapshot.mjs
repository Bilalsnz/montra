import { mkdir, readFile, writeFile } from "node:fs/promises";

const site = process.env.SITE_URL || "https://montra-radar.vercel.app";
const endpoint = new URL("/api/montra", site);
endpoint.searchParams.set("path", "/api/tokens");
endpoint.searchParams.set("sort", "trending");
endpoint.searchParams.set("limit", "50");

const response = await fetch(endpoint, { headers: { accept: "application/json" } });
if (!response.ok) throw new Error(`Market API returned HTTP ${response.status}`);
const envelope = await response.json();
const payload = envelope?.data;
const tokens = Array.isArray(payload) ? payload : payload?.tokens ?? payload?.data;
if (!Array.isArray(tokens) || tokens.length < 10) {
  throw new Error("Refusing to archive: API did not return at least 10 market records.");
}

const now = new Date();
const date = now.toISOString();
const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const isoDay = day.getUTCDay() || 7;
day.setUTCDate(day.getUTCDate() + 4 - isoDay);
const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
const week = Math.ceil((((day - yearStart) / 86400000) + 1) / 7);
const weekId = `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
const path = `data/market-archive/${weekId}.json`;

const entries = tokens.slice(0, 10).map((token, index) => ({
  rank: index + 1,
  address: token.address ?? token.token ?? null,
  symbol: token.symbol ?? null,
  name: token.name ?? token.symbol ?? null,
  marketCapUsd: token.marketCapUsd ?? null,
  volume24hUsd: token.volume24hUsd ?? null,
  priceUsd: token.priceUsd ?? null,
  change24hPct: token.change24hPct ?? null,
  holders: token.holders ?? null
}));
const snapshot = {
  capturedAt: date,
  week: weekId,
  source: "Montra Radar server-side proxy → Montra public market API",
  methodology: "Top 10 in the API's trending order at capture time. This is a dated point-in-time market snapshot, not a claim about the official Montra points leaderboard.",
  chainId: 99901,
  entries
};

await mkdir("data/market-archive", { recursive: true });
try {
  await readFile(path);
  console.log(`Snapshot ${weekId} already exists; preserving the first weekly capture.`);
  process.exit(0);
} catch {}
await writeFile(path, JSON.stringify(snapshot, null, 2) + "\n");

let index = { snapshots: [] };
try { index = JSON.parse(await readFile("data/market-archive/index.json", "utf8")); } catch {}
index.snapshots = [...new Set([...(index.snapshots ?? []), { week: weekId, file: path, capturedAt: date }])]
  .sort((a, b) => b.week.localeCompare(a.week));
await writeFile("data/market-archive/index.json", JSON.stringify(index, null, 2) + "\n");
console.log(`Captured ${entries.length} ranked markets for ${weekId}.`);

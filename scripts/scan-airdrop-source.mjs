import { readFile, writeFile } from "node:fs/promises";
import sourceParser from "./campaign-source.cjs";
const { extractRulesVersion } = sourceParser;

const path = "data/campaigns.json";
const sourceUrl = "https://montramarkets.xyz/airdrop";
const attemptedAt = new Date().toISOString();
const document = JSON.parse(await readFile(path, "utf8"));

try {
  const response = await fetch(sourceUrl, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "User-Agent": "MontraRadarCampaignSourceCheck/1.0 (+https://montra-radar.vercel.app)"
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Airdrop source returned HTTP ${response.status}`);
  const html = await response.text();
  const rulesVersion = extractRulesVersion(html);
  if (!rulesVersion) throw new Error("Airdrop page fetched, but no rules version could be extracted.");
  document.sourceCheck = {
    status: "ok",
    sourceUrl,
    rulesVersion,
    fetchedAt: new Date().toISOString(),
    attemptedAt,
    error: null
  };
  console.log(`Airdrop source verified: Rules v${rulesVersion}`);
} catch (error) {
  document.sourceCheck = {
    status: "unavailable",
    sourceUrl,
    rulesVersion: null,
    fetchedAt: null,
    attemptedAt,
    error: String(error?.message || error).slice(0, 240)
  };
  console.warn(`Airdrop source unavailable: ${document.sourceCheck.error}`);
}

const airdrop = (document.campaigns || []).find(item => item.id === "montra-season-2");
if (airdrop) airdrop.sourceCheck = document.sourceCheck;
await writeFile(path, JSON.stringify(document, null, 2) + "\n");

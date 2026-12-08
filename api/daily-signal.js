const fs = require("node:fs");
const path = require("node:path");

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const DAY_MS = 86400000;
const ipWindows = new Map();

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
function readJson(relative) {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), relative), "utf8")); }
  catch { return null; }
}
function previousUtcDate(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - DAY_MS).toISOString().slice(0, 10);
}
function validate(body, now = new Date()) {
  const requested = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : previousUtcDate(now);
  const edition = ["quick", "full", "thread", "market"].includes(body?.edition) ? body.edition : "full";
  const yesterday = previousUtcDate(now);
  if (requested !== yesterday) return { error: "The Daily Signal currently generates the previous UTC calendar day only.", date: yesterday };
  return { date: requested, edition };
}
function buildPayload(date, pulse, pulseStatus, market, previousMarket) {
  const start = Date.parse(date + "T00:00:00.000Z");
  const end = start + DAY_MS;
  const allPosts = Array.isArray(pulse?.posts) ? pulse.posts : [];
  const posts = allPosts.filter(post => {
    const created = Date.parse(post?.createdAt || "");
    return Number.isFinite(created) && created >= start && created < end;
  }).sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const official = posts.filter(p => String(p.handle || "").toLowerCase() === "montraxyz" || p.kind === "official");
  const replies = posts.filter(p => p.kind === "community-reply");
  const community = posts.filter(p => p.kind !== "community-reply" && !official.includes(p));
  const compact = p => ({
    createdAt:p.createdAt, author:p.author, handle:p.handle, text:String(p.text || "").slice(0,900),
    likes:Number(p.likes)||0, reposts:Number(p.reposts)||0, replies:Number(p.replies)||0,
    views:Number(p.views)||0, url:p.url, kind:p.kind || "unknown",
    conversationRoot:p.conversationRoot ? String(p.conversationRoot).slice(0,500) : undefined,
    conversationRootUrl:p.conversationRootUrl || undefined
  });
  const topPosts = [...posts].sort((a,b) => ((Number(b.likes)||0)+(Number(b.reposts)||0)*2+(Number(b.replies)||0)*2)-((Number(a.likes)||0)+(Number(a.reposts)||0)*2+(Number(a.replies)||0)*2)).slice(0,12).map(compact);
  return {
    date, timezone:"UTC",
    coverage:{
      postsInWindow:posts.length, officialPosts:official.length, communityOriginalPosts:community.length, communityReplies:replies.length,
      scanStatus:pulseStatus?.status || pulse?.status || "unknown",
      scanMode:pulseStatus?.scanMode || pulse?.scanMode || "unknown",
      snapshotRetrievedAt:pulse?.retrievedAt || pulseStatus?.snapshotRetrievedAt || null,
      scanErrors:Array.isArray(pulseStatus?.errors) ? pulseStatus.errors.slice(0,8) : [],
      caveat:"X Pulse is a partial public-data sample, not all of X. Reply fallback records replies under monitored conversations and must not be described as total community opinion."
    },
    officialPosts:official.slice(0,12).map(compact),
    communityPosts:community.slice(0,24).map(compact),
    replyExamples:replies.slice(0,12).map(compact),
    topEngagement:topPosts,
    marketSnapshot:market || null,
    previousMarketSnapshot:previousMarket || null,
    marketCaveat: market ? "Daily snapshot captured shortly after the UTC day ended. 24h fields are rolling-window API values, not guaranteed calendar-day totals." : "No verified daily market snapshot exists for this date. Do not infer yesterday's market movement from today's live values."
  };
}
function buildPrompt(data, edition) {
  const styles = {
    quick:"Create a concise 5–7 bullet executive brief with a one-sentence takeaway.",
    full:"Create a clear, substantial daily ecosystem recap with sections: The big picture, Montra, Elysium, Market watch, Community conversation, and What to watch next. Include only sections supported by evidence.",
    thread:"Write a useful 6–8 post X thread. Each post must be independently readable. Include a final sources/coverage note in the last post.",
    market:"Focus on market snapshot evidence, token-level changes only when comparable snapshots exist, launches only when explicitly evidenced, and explain what cannot be concluded."
  };
  return [
    "You are The Daily Signal, an evidence-led analyst inside Montra Radar, an independent Montra and Elysium ecosystem intelligence dashboard.",
    "Produce a recap for the UTC calendar day stated in the dataset. The dataset is the only factual source. Never use outside knowledge or invent dates, token names, launches, prices, volume, market-cap changes, partnerships, announcements, user sentiment, or causes.",
    "Separate verified Montra official-account posts, community original posts, and replies. A reply sample is not all X and must not be framed as community consensus. The overall X Pulse sample may be partial; disclose that clearly and avoid claiming completeness.",
    "Market snapshots are point-in-time records. Compare a token with the previous snapshot only when both records contain the same address or symbol and comparable numeric fields. Rolling 24h volume/change fields are not calendar-day totals. If the previous snapshot is missing, state that daily historical comparison is still collecting and do not infer movers.",
    "If no evidence exists for launches, partnerships, or a category, say no verified item was captured; do not fill space with speculation. Distinguish facts from interpretation and include source links when available. Keep the writing direct, specific, and free of hype or financial advice.",
    "Requested format: " + styles[edition],
    "Evidence dataset: " + JSON.stringify(data).slice(0, 18000)
  ].join("\n\n");
}
function extractText(payload) {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  return steps.filter(step => step?.type === "model_output")
    .flatMap(step => Array.isArray(step.content) ? step.content : [])
    .filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text).join("").trim();
}
function allowIp(ip) {
  const now = Date.now();
  const recent = (ipWindows.get(ip) || []).filter(time => now - time < DAY_MS);
  if (recent.length >= 8) return false;
  recent.push(now); ipWindows.set(ip, recent);
  if (ipWindows.size > 2000) for (const [key, times] of ipWindows) if (!times.some(time => now-time < DAY_MS)) ipWindows.delete(key);
  return true;
}
async function handler(req,res) {
  if (req.method !== "POST") return json(res,405,{error:"Method not allowed"});
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json(res,503,{error:"The Daily Signal is not configured. GEMINI_API_KEY is required on the server."});
  const input = validate(req.body);
  if (input.error) return json(res,400,{error:input.error,date:input.date});
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  if (!allowIp(ip)) return json(res,429,{error:"This network has reached the daily recap limit. Try again tomorrow."});
  const pulse = readJson("data/x-pulse.json");
  const pulseStatus = readJson("data/x-pulse-status.json");
  const market = readJson("data/daily-market/" + input.date + ".json");
  const priorDate = new Date(Date.parse(input.date + "T00:00:00Z") - DAY_MS).toISOString().slice(0,10);
  const previousMarket = readJson("data/daily-market/" + priorDate + ".json");
  if (!pulse && !market) return json(res,503,{error:"No collected source data is available yet. Please try after the next data scan."});
  const dataset = buildPayload(input.date,pulse,pulseStatus,market,previousMarket);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),30000);
  try {
    const response = await fetch(GEMINI_URL,{
      method:"POST",
      headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
      signal:controller.signal,
      body:JSON.stringify({
        model:GEMINI_MODEL,input:buildPrompt(dataset,input.edition),store:false,
        generation_config:{temperature:0.35,max_output_tokens:input.edition==="full"?2200:input.edition==="thread"?2000:1200,thinking_level:"minimal"}
      })
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) return json(res,response.status===429?429:502,{error:payload?.error?.message || "Gemini could not generate the recap."});
    if (payload?.status==="incomplete" || payload?.status==="failed") return json(res,502,{error:payload?.error?.message || "Gemini did not complete the recap. Try again."});
    const recap = extractText(payload);
    if (!recap) return json(res,502,{error:"Gemini returned no recap text. Try again."});
    return json(res,200,{
      recap,date:input.date,edition:input.edition,model:GEMINI_MODEL,
      sources:{posts:dataset.coverage.postsInWindow,officialPosts:dataset.coverage.officialPosts,communityPosts:dataset.coverage.communityOriginalPosts,replies:dataset.coverage.communityReplies,marketSnapshot:!!market,previousMarketSnapshot:!!previousMarket,scanStatus:dataset.coverage.scanStatus,scanMode:dataset.coverage.scanMode}
    });
  } catch(error) {
    return json(res,error.name==="AbortError"?504:502,{error:error.name==="AbortError"?"Recap generation timed out. Try again.":"Could not reach the AI provider."});
  } finally { clearTimeout(timer); }
}
handler._buildPayload=buildPayload;
handler._buildPrompt=buildPrompt;
handler._extractText=extractText;
handler._previousUtcDate=previousUtcDate;
handler._validate=validate;
handler._resetRateLimits=()=>ipWindows.clear();
module.exports=handler;

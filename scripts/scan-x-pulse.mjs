#!/usr/bin/env node
// Free, keyless keyword discovery through public web indexes, hydrated by FxTwitter.
// Diagnostic runner trigger: capture control hydration and raw per-candidate failures.
import fs from "node:fs";
import path from "node:path";

const BASE = "https://api.fxtwitter.com/2";
const WINDOW_HOURS = 72;
const MAX_POSTS = 100;
const MAX_KEYWORD_HITS_PER_SCAN = 20;
const KEYWORDS_PATH = process.env.X_PULSE_KEYWORDS || "data/x-pulse-keywords.json";
const FALLBACK_HANDLES = ["MontraXYZ"];
const MAX_CONVERSATIONS_PER_HANDLE = 8;
const MAX_COMMUNITY_AUTHORS = 8;
const USER_AGENT = "MontraRadar/1.0 (+https://montra-radar.vercel.app)";
const PARALLEL_URL = "https://search.parallel.ai/mcp";
const EXA_URL = "https://mcp.exa.ai/mcp";

export function loadKeywords(file = KEYWORDS_PATH) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(parsed.keywords)) throw new Error("Keyword config must contain a keywords array.");
  return parsed.keywords.filter(item => item && item.enabled !== false && typeof item.query === "string" && item.query.trim());
}

export function normalizeStatus(input, query, retrievedAt = new Date().toISOString(), source = "Parallel/Exa public web index + FxTwitter hydration") {
  if (!input || typeof input !== "object") return null;
  const status = input.tweet || input.status || input.result || input.data || input;
  if (!status || typeof status !== "object" || status.type === "tombstone") return null;
  const author = status.author || status.user || {};
  const id = status.id_str || status.id || status.tweet_id;
  const handle = author.screen_name || author.username || author.handle || "";
  const createdAt = status.created_at || status.createdAt || status.date || null;
  const text = status.text || status.full_text || status.raw_text?.text || "";
  if (!id || !text || !createdAt) return null;
  const url = status.url || (handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/web/status/${id}`);
  const isReply = Boolean(status.in_reply_to_status_id || status.in_reply_to_status_id_str || status.replying_to_status || status.replying_to || status.reply_to || status.inReplyTo);
  return {
    id: String(id), url, text: String(text).slice(0, 1200),
    author: author.name || author.display_name || handle || "X user",
    handle: String(handle).replace(/^@/, ""),
    avatar: author.avatar_url || author.avatar || null,
    createdAt: new Date(createdAt).toISOString(),
    likes: status.likes ?? status.like_count ?? status.metrics?.likes ?? null,
    reposts: status.reposts ?? status.retweets ?? status.repost_count ?? status.metrics?.retweets ?? null,
    replies: status.replies ?? status.reply_count ?? status.metrics?.replies ?? null,
    views: status.views ?? status.view_count ?? status.metrics?.views ?? null,
    query, source, retrievedAt,
    kind: isReply ? "community-reply" : "community-post"
  };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...(options.headers || {}) }, signal: AbortSignal.timeout(20000) });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { throw new Error(`Invalid JSON from ${new URL(url).hostname} (HTTP ${response.status}).`); }
  if (!response.ok) {
    const error = new Error(`${new URL(url).hostname} returned HTTP ${response.status}: ${body?.message || body?.error || response.statusText}`);
    error.diagnostic = { httpStatus: response.status, responseMessage: body?.message || body?.error || response.statusText, responseBody: text.slice(0, 500) };
    throw error;
  }
  return body;
}

function extractStatusIds(payload) {
  const found = new Map();
  const add = value => {
    const text = String(value || "");
    const re = /https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/(?:([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})|i\/web\/status\/(\d{5,25}))/g;
    let match;
    while ((match = re.exec(text))) {
      const username = match[1] || "";
      const id = match[2] || match[3];
      found.set(id, { id: String(id), username, originalUrl: match[0], url: match[0] });
    }
  };
  const walk = value => {
    if (typeof value === "string") add(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(payload);
  return [...found.values()];
}

async function searchMcp(provider, query, freshnessDate = null) {
  const parallel = provider === "parallel";
  const url = parallel ? PARALLEL_URL : EXA_URL;
  const freshQuery = freshnessDate ? `${query} after:${freshnessDate}` : query;
  const args = parallel
    ? { objective: `Find original public X/Twitter posts published on or after ${freshnessDate || "recently"} matching: ${query}`, search_queries: [query], session_id: "montra-radar-x-pulse" }
    : { query: freshQuery, numResults: 20 };
  const payload = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: parallel ? "web_search" : "web_search_exa", arguments: args } };
  const response = await fetch(url, { method: "POST", headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json", "User-Agent": USER_AGENT }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20000) });
  const raw = await response.text();
  if (!response.ok) throw new Error(`${provider} search HTTP ${response.status}`);
  let parsed = null;
  if (raw.trim().startsWith("{")) { try { parsed = JSON.parse(raw); } catch {} }
  if (!parsed) {
    for (const line of raw.split("\n")) {
      if (line.startsWith("data: ")) { try { parsed = JSON.parse(line.slice(6)); if (parsed?.result || parsed?.error) break; } catch {} }
    }
  }
  if (!parsed || parsed.error || parsed.result?.isError) {
    const detail = parsed?.error?.message || parsed?.result?.content?.map(item => item.text || "").join(" ").slice(0, 700) || raw.slice(0, 700);
    throw new Error(`${provider} returned an invalid or error MCP response: ${detail || "empty response"}`);
  }
  return extractStatusIds(parsed);
}

async function fetchSearch(query, limit = 20, freshnessDate = null) {
  const errors = [];
  const results = await Promise.all(["parallel", "exa"].map(async provider => {
    try {
      const hits = await searchMcp(provider, query, freshnessDate);
      if (!hits.length) errors.push(`${provider}: no indexed X status URLs`);
      return { provider, hits };
    } catch (error) {
      errors.push(`${provider}: ${error.message}`);
      return { provider, hits: [] };
    }
  }));
  const providers = results.filter(result => result.hits.length).map(result => result.provider);
  const combined = new Map();
  // Alternate providers so one index cannot crowd out the other.
  for (let index = 0; combined.size < limit; index++) {
    let added = false;
    for (const result of results) {
      const hit = result.hits[index];
      if (hit && !combined.has(hit.id) && combined.size < limit) {
        combined.set(hit.id, hit);
        added = true;
      }
    }
    if (!added) break;
  }
  if (!combined.size) throw new Error(errors.join(" | ") || "No free search backend returned results.");
  return { hits: [...combined.values()], provider: providers.join("+"), errors };
}

async function hydrateHit(hit, query, retrievedAt) {
  const body = await fetchJson(`${BASE}/status/${encodeURIComponent(hit.id)}`);
  const status = body.tweet || body.status || body.result || body;
  const normalized = normalizeStatus(status, query, retrievedAt);
  return normalized || null;
}

async function requestFx(endpoint) {
  const body = await fetchJson(BASE + endpoint);
  if (Number(body.code ?? 200) !== 200) throw new Error(body.message || "FxTwitter request failed.");
  return body;
}

async function fetchConversationFallback(now = new Date(), queryTerms = []) {
  const cutoffSeconds = Math.floor((now.getTime() - WINDOW_HOURS * 3600000) / 1000);
  const posts = [], errors = [];
  let handlesSucceeded = 0;
  for (const handle of FALLBACK_HANDLES) {
    try {
      const timeline = await requestFx(`/profile/${encodeURIComponent(handle)}/statuses?count=30&since=${cutoffSeconds}`);
      handlesSucceeded++;
      const roots = (Array.isArray(timeline.results) ? timeline.results : []).filter(row => row && row.type !== "thread").slice(0, MAX_CONVERSATIONS_PER_HANDLE);
      for (const root of roots) {
        const rootPost = normalizeStatus(root, `@${handle} timeline`, now.toISOString(), "FxTwitter / FxEmbed");
        if (rootPost) { rootPost.kind = "official-post"; posts.push(rootPost); }
        const id = root?.id_str || root?.id;
        if (!id) continue;
        try {
          const conversation = await requestFx(`/conversation/${encodeURIComponent(String(id))}?ranking_mode=recency`);
          for (const reply of (Array.isArray(conversation.replies) ? conversation.replies : [])) {
            const post = normalizeStatus(reply, `replies to @${handle}`, now.toISOString(), "FxTwitter / FxEmbed");
            if (post) { post.kind = "community-reply"; post.conversationRoot = rootPost?.text?.slice(0, 240) || ""; post.conversationRootUrl = rootPost?.url || ""; posts.push(post); }
          }
        } catch (error) { errors.push(error.message); }
      }
    } catch (error) { errors.push(error.message); }
  }
  const communityTimelines = await fetchCommunityAuthorTimelines({ posts, now, queryTerms });
  posts.push(...communityTimelines.posts);
  errors.push(...communityTimelines.errors);
  return { posts, handlesSucceeded, errors, communityAuthorsScanned: communityTimelines.authorsScanned };
}

function matchesQueryTerms(post, terms = []) {
  if (!Array.isArray(terms) || !terms.length) return true;
  const haystack = `${post?.text || ""} ${post?.handle || ""} ${post?.author || ""}`.toLowerCase();
  return terms.some(term => haystack.includes(String(term).toLowerCase()));
}

export async function fetchCommunityAuthorTimelines({ posts = [], now = new Date(), queryTerms = [], timelineFetcher = requestFx } = {}) {
  const handles = [...new Set(posts
    .filter(post => post?.kind === "community-reply" && post.handle && post.handle.toLowerCase() !== "montraxyz")
    .map(post => post.handle))]
    .slice(0, MAX_COMMUNITY_AUTHORS);
  const discovered = [], errors = [];
  const cutoffSeconds = Math.floor((now.getTime() - WINDOW_HOURS * 3600000) / 1000);
  await Promise.all(handles.map(async handle => {
    try {
      const timeline = await timelineFetcher(`/profile/${encodeURIComponent(handle)}/statuses?count=20&since=${cutoffSeconds}`);
      for (const row of (Array.isArray(timeline.results) ? timeline.results : [])) {
        if (!row || row.type === "thread" || row.reposted_by) continue;
        const post = normalizeStatus(row, `community author @${handle}`, now.toISOString(), "FxTwitter / FxEmbed");
        if (!post || post.kind !== "community-post" || !matchesQueryTerms(post, queryTerms)) continue;
        post.discoverySource = "community-author-timeline";
        discovered.push(post);
      }
    } catch (error) { errors.push(`@${handle} timeline: ${error.message}`); }
  }));
  return { posts: discovered, errors, authorsScanned: handles.length };
}

function readPrevious(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { posts: [] }; }
}

export async function buildSnapshot({ previous = { posts: [] }, now = new Date(), keywords = null, searcher = fetchSearch, hydrator = hydrateHit, fallbackFetcher = fetchConversationFallback } = {}) {
  const retrievedAt = now.toISOString();
  const cutoff = now.getTime() - WINDOW_HOURS * 3600000;
  const activeKeywords = keywords || loadKeywords();
  const prior = (Array.isArray(previous?.posts) ? previous.posts : []).map(post => {
    if (post?.query?.startsWith("replies to @") || post?.query?.endsWith(" timeline")) return { ...post, source: "FxTwitter / FxEmbed" };
    return post;
  });
  const relevanceTerms = [...new Set(activeKeywords.flatMap(item => item.queryTerms || []))];
  const byId = new Map(prior.filter(p => p?.id && Date.parse(p.createdAt) >= cutoff && (!(p.source || "").includes("public web index") || matchesQueryTerms(p, relevanceTerms))).map(p => [String(p.id), p]));
  const queriesSucceeded = [], errors = [], providers = new Set();
  let keywordHits = 0;
  let keywordHydratedCount = 0;
  let hydrationFailures = 0;
  const seenHitIds = new Set();
  const candidateDiagnostics = [];

  for (let index = 0; index < activeKeywords.length && keywordHits < MAX_KEYWORD_HITS_PER_SCAN; index++) {
    const item = activeKeywords[index];
    const remainingQueries = activeKeywords.length - index;
    const remainingBudget = MAX_KEYWORD_HITS_PER_SCAN - keywordHits;
    const queryLimit = Math.min(Number(item.maxResults || 20), Math.max(1, Math.ceil(remainingBudget / remainingQueries)));
    try {
      const freshnessDate = new Date(cutoff).toISOString().slice(0, 10);
      const result = await searcher(item.query, queryLimit, freshnessDate);
      queriesSucceeded.push(item.id || item.query);
      providers.add(result.provider || "public-web-index");
      const providerErrors = result.errors || [];
      for (const providerError of providerErrors) errors.push(`${item.id || item.query}: ${providerError}`);
      let queryHydrationFailures = 0;
      let firstHydrationError = "";
      for (const hit of (result.hits || []).slice(0, queryLimit)) {
        if (!hit?.id || seenHitIds.has(String(hit.id)) || keywordHits >= MAX_KEYWORD_HITS_PER_SCAN) continue;
        seenHitIds.add(String(hit.id));
        keywordHits++;
        const diagnostic = { query: item.id || item.query, originalUrl: hit.originalUrl || hit.url || null, parsedId: String(hit.id), outcome: "unknown" };
        try {
          const post = await hydrator(hit, item.query, retrievedAt);
          if (!post) diagnostic.outcome = "normalizer_returned_null";
          else if (!post.id || !post.createdAt) diagnostic.outcome = "missing_required_fields";
          else if (Date.parse(post.createdAt) < cutoff) diagnostic.outcome = "outside_72h_window";
          else if (item.excludeReplies !== false && post.kind === "community-reply") diagnostic.outcome = "excluded_reply";
          else if (item.requireTextMatch && !matchesQueryTerms(post, item.queryTerms)) diagnostic.outcome = "failed_query_term_match";
          else {
            const existing = byId.get(post.id);
            byId.set(post.id, existing ? { ...existing, ...post, firstSeenAt: existing.firstSeenAt || retrievedAt } : { ...post, firstSeenAt: retrievedAt });
            keywordHydratedCount++;
            diagnostic.outcome = "stored";
          }
          if (post) {
            diagnostic.normalizedId = String(post.id || "");
            diagnostic.createdAt = post.createdAt || null;
            diagnostic.kind = post.kind || null;
          }
        } catch (error) {
          queryHydrationFailures++;
          hydrationFailures++;
          if (!firstHydrationError) firstHydrationError = error.message;
          diagnostic.outcome = "request_failed";
          diagnostic.error = error.message;
          diagnostic.httpStatus = error.diagnostic?.httpStatus ?? null;
          diagnostic.responseMessage = error.diagnostic?.responseMessage ?? null;
          diagnostic.responseBody = error.diagnostic?.responseBody ?? null;
        }
        candidateDiagnostics.push(diagnostic);
      }
      if (queryHydrationFailures) errors.push(`${item.id || item.query}: ${queryHydrationFailures} post hydration failures (first: ${firstHydrationError}).`);
    } catch (error) { errors.push(`${item.id || item.query}: ${error.message}`); }
  }

  let scanMode = "keyword-discovery";
  if (!queriesSucceeded.length) {
    const fallback = await fallbackFetcher(now, relevanceTerms);
    if (!fallback || !Number(fallback.handlesSucceeded)) throw new Error("Free keyword search and public-account fallback failed; previous snapshot remains untouched. " + [...errors, ...(fallback?.errors || [])].join(" | "));
    scanMode = "account-and-conversation-fallback";
    errors.push(...(fallback.errors || []));
    for (const post of fallback.posts || []) {
      if (!post?.id || Date.parse(post.createdAt) < cutoff) continue;
      const existing = byId.get(String(post.id));
      byId.set(String(post.id), existing ? { ...existing, ...post, firstSeenAt: existing.firstSeenAt || retrievedAt } : { ...post, firstSeenAt: retrievedAt });
    }
  } else {
    // Supplement keyword discovery with official account timeline and replies.
    try {
      const fallback = await fallbackFetcher(now, relevanceTerms);
      for (const post of fallback.posts || []) {
        if (!post?.id || Date.parse(post.createdAt) < cutoff) continue;
        const existing = byId.get(String(post.id));
        byId.set(String(post.id), existing ? { ...existing, ...post, firstSeenAt: existing.firstSeenAt || retrievedAt } : { ...post, firstSeenAt: retrievedAt });
      }
      if (fallback.errors?.length) errors.push(...fallback.errors);
    } catch (error) { errors.push(`account supplement: ${error.message}`); }
  }

  const posts = [...byId.values()].filter(p => Date.parse(p.createdAt) >= cutoff)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, MAX_POSTS);
  return {
    schemaVersion: 2, source: "Parallel/Exa public web indexes + FxTwitter public syndication",
    retrievedAt, windowHours: WINDOW_HOURS, status: errors.length ? "partial" : "ok",
    scanMode, providers: [...providers], queriesSucceeded, queryErrors: errors,
    keywordHitCount: keywordHits, keywordPostCount: posts.filter(post => (post.source || "").includes("public web index") && post.kind === "community-post").length, keywordHydratedCount, hydrationFailures, candidateDiagnostics, postCount: posts.length, posts
  };
}

async function main() {
  const outputPath = process.env.X_PULSE_OUTPUT || "data/x-pulse.json";
  const statusPath = process.env.X_PULSE_STATUS || "data/x-pulse-status.json";
  const previousPath = process.env.X_PULSE_PREVIOUS || outputPath;
  const attemptedAt = new Date().toISOString();
  let previousStatus = {};
  try { previousStatus = JSON.parse(fs.readFileSync(statusPath, "utf8")); } catch {}
  fs.mkdirSync(path.dirname(statusPath), { recursive: true });

  try {
    const previousSnapshot = readPrevious(previousPath);
    const previousIds = new Set((previousSnapshot?.posts || []).map(post => String(post.id)));
    let snapshot = await buildSnapshot({ previous: previousSnapshot });
    const controlPosts = (previousSnapshot?.posts || []).filter(post => post?.id && post?.url).slice(0, 3);
    const controlTest = [];
    for (const post of controlPosts) {
      try {
        const hydrated = await hydrateHit({ id: String(post.id), url: post.url, originalUrl: post.url }, "stored-post-control", attemptedAt);
        controlTest.push({ id: String(post.id), url: post.url, outcome: hydrated ? "hydrated" : "normalizer_returned_null", normalizedId: hydrated?.id ? String(hydrated.id) : null, createdAt: hydrated?.createdAt || null });
      } catch (error) {
        controlTest.push({ id: String(post.id), url: post.url, outcome: "request_failed", error: error.message, httpStatus: error.diagnostic?.httpStatus ?? null, responseMessage: error.diagnostic?.responseMessage ?? null, responseBody: error.diagnostic?.responseBody ?? null });
      }
    }
    snapshot.controlTest = controlTest;
    // Never let a transient upstream/normalization regression erase a healthy rolling snapshot.
    if (snapshot.postCount === 0 && (previousSnapshot?.posts || []).length > 0) {
      const cutoff = Date.now() - WINDOW_HOURS * 3600000;
      const retained = previousSnapshot.posts.filter(post => Date.parse(post.createdAt) >= cutoff);
      if (retained.length) snapshot = {
        ...snapshot,
        status: "partial",
        posts: retained,
        postCount: retained.length,
        queryErrors: [...(snapshot.queryErrors || []), `New scan returned zero posts; retained ${retained.length} previous posts.`]
      };
    }
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2) + "\n");
    const dead404 = (snapshot.queryErrors || []).filter(error => /HTTP 404/i.test(error)).length;
    const status = {
      schemaVersion: 1,
      lastAttemptAt: attemptedAt,
      lastSuccessAt: snapshot.status === "ok" ? snapshot.retrievedAt : (previousStatus.lastSuccessAt || null),
      status: snapshot.status,
      scanMode: snapshot.scanMode,
      snapshotRetrievedAt: snapshot.retrievedAt,
      postCount: snapshot.postCount,
      channels: {
        keyword: {
          candidates: snapshot.keywordHitCount,
          hydrated: snapshot.keywordHydratedCount,
          hydrationFailures: snapshot.hydrationFailures,
          dead404,
          storedPosts: snapshot.keywordPostCount,
          newPosts: snapshot.posts.filter(post => (post.source || "").includes("public web index") && !previousIds.has(String(post.id))).length,
          candidateDetails: snapshot.candidateDiagnostics || []
        },
        fallback: {
          posts: snapshot.posts.filter(post => !(post.source || "").includes("public web index")).length
        }
      },
      errors: snapshot.queryErrors || [],
      controlTest: snapshot.controlTest || []
    };
    fs.writeFileSync(statusPath, JSON.stringify(status, null, 2) + "\n");
    console.log(JSON.stringify({ ...status, lastSuccessAt: status.lastSuccessAt }, null, 2));
  } catch (error) {
    const status = {
      schemaVersion: 1,
      lastAttemptAt: attemptedAt,
      lastSuccessAt: previousStatus.lastSuccessAt || null,
      status: "failed",
      scanMode: previousStatus.scanMode || null,
      snapshotRetrievedAt: previousStatus.snapshotRetrievedAt || null,
      postCount: previousStatus.postCount ?? null,
      channels: previousStatus.channels || {},
      errors: [error?.stack || error?.message || String(error)]
    };
    fs.writeFileSync(statusPath, JSON.stringify(status, null, 2) + "\n");
    console.error(error?.stack || error?.message || error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();

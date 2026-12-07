#!/usr/bin/env node
// Hourly public X conversation scan via FxTwitter (FxEmbed). No X credentials.
import fs from "node:fs";
import path from "node:path";

const BASE = "https://api.fxtwitter.com/2";
const QUERIES = ["Montra Elysium", '"montra.exchange"', "Montra token"];
const WINDOW_HOURS = 72;
const MAX_POSTS = 80;
const FALLBACK_HANDLES = ["MontraXYZ"];
const MAX_CONVERSATIONS_PER_HANDLE = 8;

export function normalizeStatus(status, query, retrievedAt = new Date().toISOString()) {
  if (!status || typeof status !== "object" || status.type === "tombstone") return null;
  const author = status.author || status.user || {};
  const id = status.id_str || status.id || status.tweet_id;
  const handle = author.screen_name || author.username || author.handle || "";
  const createdAt = status.created_at || status.createdAt || status.date || null;
  const text = status.text || status.full_text || status.raw_text?.text || "";
  if (!id || !text || !createdAt) return null;
  const url = status.url || (handle ? `https://x.com/${handle}/status/${id}` : `https://x.com/i/web/status/${id}`);
  return {
    id: String(id), url, text: String(text).slice(0, 1200),
    author: author.name || author.display_name || handle || "X user",
    handle: String(handle).replace(/^@/, ""),
    avatar: author.avatar_url || author.avatar || null,
    createdAt: new Date(createdAt).toISOString(),
    likes: status.likes ?? status.like_count ?? null,
    reposts: status.reposts ?? status.retweets ?? status.repost_count ?? null,
    replies: status.replies ?? status.reply_count ?? null,
    views: status.views ?? status.view_count ?? null,
    query, source: "FxTwitter / FxEmbed", retrievedAt
  };
}


async function requestFx(path) {
  const response = await fetch(BASE + path, {
    headers: { Accept: "application/json", "User-Agent": "MontraRadar/1.0 (+https://montra-radar.vercel.app)" },
    signal: AbortSignal.timeout(25000)
  });
  if (response.status === 204) return { code: 200, results: [] };
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || Number(body.code ?? response.status) !== 200) {
    throw new Error("FxTwitter request failed at " + path + " (HTTP " + response.status + ", API " + (body?.code ?? "unknown") + "): " + (body?.message || response.statusText));
  }
  return body;
}

async function fetchConversationFallback(now = new Date()) {
  const cutoffSeconds = Math.floor((now.getTime() - WINDOW_HOURS * 60 * 60 * 1000) / 1000);
  const posts = [];
  const errors = [];
  let handlesSucceeded = 0;
  for (const handle of FALLBACK_HANDLES) {
    try {
      const timeline = await requestFx("/profile/" + encodeURIComponent(handle) + "/statuses?count=30&since=" + cutoffSeconds);
      handlesSucceeded++;
      const roots = (Array.isArray(timeline.results) ? timeline.results : [])
        .filter(row => row && row.type !== "thread")
        .slice(0, MAX_CONVERSATIONS_PER_HANDLE);
      for (const root of roots) {
        const rootPost = normalizeStatus(root, "@" + handle + " timeline", now.toISOString());
        if (rootPost) posts.push({ ...rootPost, kind: "official-post" });
        const id = root?.id_str || root?.id;
        if (!id) continue;
        try {
          const conversation = await requestFx("/conversation/" + encodeURIComponent(String(id)) + "?ranking_mode=recency");
          for (const reply of (Array.isArray(conversation.replies) ? conversation.replies : [])) {
            const post = normalizeStatus(reply, "replies to @" + handle, now.toISOString());
            if (!post) continue;
            posts.push({ ...post, kind: "community-reply", conversationRoot: rootPost?.text?.slice(0, 240) || "", conversationRootUrl: rootPost?.url || "" });
          }
        } catch (error) { errors.push(error.message); }
      }
    } catch (error) { errors.push(error.message); }
  }
  return { posts, handlesSucceeded, errors };
}

async function fetchSearch(query) {
  const url = new URL(BASE + "/search");
  url.searchParams.set("q", query);
  url.searchParams.set("feed", "latest");
  url.searchParams.set("count", "50");
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "MontraRadar/1.0 (+https://montra-radar.vercel.app)" },
    signal: AbortSignal.timeout(25000)
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || Number(body.code ?? response.status) !== 200) {
    throw new Error(`FxTwitter search failed for "${query}" (HTTP ${response.status}, API ${body?.code ?? "unknown"}): ${body?.message || response.statusText}`);
  }
  if (!Array.isArray(body.results)) throw new Error(`FxTwitter returned an unexpected result shape for "${query}".`);
  return body.results;
}

function readPrevious(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { posts: [] }; }
}

export async function buildSnapshot({ previous = { posts: [] }, now = new Date(), fetcher = fetchSearch, fallbackFetcher = fetchConversationFallback } = {}) {
  const retrievedAt = now.toISOString();
  const cutoff = now.getTime() - WINDOW_HOURS * 60 * 60 * 1000;
  const prior = Array.isArray(previous?.posts) ? previous.posts : [];
  const byId = new Map(prior.filter(p => p?.id && Date.parse(p.createdAt) >= cutoff).map(p => [String(p.id), p]));
  const queryResults = [];
  const errors = [];

  for (const query of QUERIES) {
    try {
      const rows = await fetcher(query);
      queryResults.push(query);
      for (const row of rows) {
        const post = normalizeStatus(row, query, retrievedAt);
        if (!post || Date.parse(post.createdAt) < cutoff) continue;
        if (!/(montra|montra\.exchange|elysium)/i.test(post.text)) continue;
        const existing = byId.get(post.id);
        byId.set(post.id, existing ? { ...existing, ...post, firstSeenAt: existing.firstSeenAt || retrievedAt } : { ...post, firstSeenAt: retrievedAt });
      }
    } catch (error) {
      errors.push(error.message);
    }
  }

  let scanMode = "search";
  if (!queryResults.length) {
    try {
      const fallback = await fallbackFetcher(now);
      if (!fallback || !Number(fallback.handlesSucceeded)) throw new Error("No monitored public timeline could be read. " + ((fallback?.errors || []).join(" | ") || "No fallback detail returned."));
      scanMode = "official-account-replies-fallback";
      errors.push(...(fallback.errors || []));
      for (const post of (fallback.posts || [])) {
        if (!post?.id || Date.parse(post.createdAt) < cutoff) continue;
        const existing = byId.get(String(post.id));
        byId.set(String(post.id), existing ? { ...existing, ...post, firstSeenAt: existing.firstSeenAt || retrievedAt } : { ...post, firstSeenAt: retrievedAt });
      }
    } catch (error) {
      throw new Error("FxTwitter search is unavailable and the public-account reply fallback also failed. Previous snapshot is left untouched. " + errors.join(" | ") + " | " + error.message);
    }
  }
  const posts = [...byId.values()]
    .filter(p => Date.parse(p.createdAt) >= cutoff)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_POSTS);
  return {
    schemaVersion: 1, source: "FxTwitter / FxEmbed public JSON API",
    retrievedAt, windowHours: WINDOW_HOURS, status: errors.length ? "partial" : "ok", scanMode,
    queriesSucceeded: queryResults, queryErrors: errors,
    postCount: posts.length, posts
  };
}

async function main() {
  const previousPath = process.env.X_PULSE_PREVIOUS || "";
  const outputPath = process.env.X_PULSE_OUTPUT || "data/x-pulse.json";
  const previous = previousPath ? readPrevious(previousPath) : readPrevious(outputPath);
  const snapshot = await buildSnapshot({ previous });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2) + "\n");
  console.log(JSON.stringify({
    status: snapshot.status, queriesSucceeded: snapshot.queriesSucceeded,
    queryErrors: snapshot.queryErrors, posts: snapshot.postCount,
    retrievedAt: snapshot.retrievedAt, outputPath
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

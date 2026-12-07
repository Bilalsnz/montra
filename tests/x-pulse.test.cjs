const test = require("node:test");
const assert = require("node:assert/strict");

test("normalizes a hydrated public X status and identifies replies", async () => {
  const { normalizeStatus } = await import("../scripts/scan-x-pulse.mjs");
  const post = normalizeStatus({
    id: "1234567890123456789", text: "Montra is building on Elysium",
    created_at: "2026-12-07T09:00:00.000Z",
    author: { name: "Example", screen_name: "example" },
    metrics: { likes: 12, retweets: 3 }
  }, "Montra", "2026-12-07T10:00:00.000Z");
  assert.equal(post.id, "1234567890123456789");
  assert.equal(post.kind, "community-post");
  assert.equal(post.likes, 12);
  const reply = normalizeStatus({
    id: "2", text: "reply", created_at: "2026-12-07T09:00:00.000Z",
    in_reply_to_status_id: "1", author: { screen_name: "a" }
  }, "Montra");
  assert.equal(reply.kind, "community-reply");
  assert.equal(normalizeStatus({ type: "tombstone" }, "Montra"), null);
});

test("loads only enabled keyword queries from config", async () => {
  const { loadKeywords } = await import("../scripts/scan-x-pulse.mjs");
  const keywords = loadKeywords("data/x-pulse-keywords.json");
  assert.ok(keywords.length >= 4);
  assert.ok(keywords.every(item => item.enabled !== false && item.query));
});

test("keyword scanner hydrates, excludes replies, deduplicates and retains the rolling window", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T10:00:00.000Z");
  const previous = { posts: [{
    id: "42", url: "https://x.com/a/status/42", text: "Montra on Elysium",
    author: "A", handle: "a", createdAt: "2026-12-07T09:00:00.000Z",
    firstSeenAt: "2026-12-07T09:05:00.000Z"
  }] };
  const snapshot = await buildSnapshot({
    previous, now, keywords: [{ id: "test", query: "Montra", maxResults: 20 }],
    searcher: async () => ({ provider: "parallel", hits: [{ id: "42" }, { id: "43" }, { id: "44" }] }),
    hydrator: async hit => ({
      id: hit.id, url: `https://x.com/a/status/${hit.id}`, text: "Montra Elysium",
      author: "A", handle: "a", createdAt: "2026-12-07T09:10:00.000Z",
      kind: hit.id === "44" ? "community-reply" : "community-post"
    }),
    fallbackFetcher: async () => ({ posts: [], errors: [] })
  });
  assert.equal(snapshot.posts.length, 2);
  assert.equal(snapshot.posts.some(post => post.id === "44"), false);
  assert.equal(snapshot.posts.find(post => post.id === "42").firstSeenAt, "2026-12-07T09:05:00.000Z");
  assert.equal(snapshot.scanMode, "keyword-discovery");
});

test("scanner uses account/conversation fallback only when all keyword providers fail", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T10:00:00.000Z");
  const snapshot = await buildSnapshot({
    previous: { posts: [] }, now, keywords: [{ id: "test", query: "Montra" }],
    searcher: async () => { throw new Error("search unavailable"); },
    fallbackFetcher: async () => ({
      handlesSucceeded: 1, errors: [],
      posts: [{ id: "77", url: "https://x.com/a/status/77", text: "Montra reply",
        author: "A", handle: "a", createdAt: "2026-12-07T09:50:00.000Z", kind: "community-reply" }]
    })
  });
  assert.equal(snapshot.scanMode, "account-and-conversation-fallback");
  assert.equal(snapshot.posts[0].kind, "community-reply");
});

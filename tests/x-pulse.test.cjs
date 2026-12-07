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
    replying_to_status: "1", author: { screen_name: "a" }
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


test("keyword scan enforces a global 20-hit budget and continues after individual hydration failures", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T13:00:00.000Z");
  const keywords = Array.from({ length: 5 }, (_, index) => ({
    id: `query-${index}`, query: `Montra ${index}`, maxResults: 20
  }));
  const limits = [];
  const snapshot = await buildSnapshot({
    previous: { posts: [] }, now, keywords,
    searcher: async (query, limit) => {
      limits.push(limit);
      const index = Number(query.split(" ").at(-1));
      return {
        provider: "parallel",
        hits: Array.from({ length: 10 }, (_, n) => ({ id: `${index}-${n}` }))
      };
    },
    hydrator: async hit => {
      if (hit.id === "0-1" || hit.id === "2-0") throw new Error("FxTwitter 404");
      return {
        id: hit.id, url: `https://x.com/a/status/${hit.id}`, text: "Montra Elysium",
        author: "A", handle: "a", createdAt: "2026-12-07T12:00:00.000Z",
        source: "Parallel/Exa public web index + FxTwitter hydration", kind: "community-post"
      };
    },
    fallbackFetcher: async () => ({ posts: [], errors: [] })
  });
  assert.equal(snapshot.keywordHitCount, 20);
  assert.equal(snapshot.keywordPostCount, 18);
  assert.equal(snapshot.hydrationFailures, 2);
  assert.equal(limits.reduce((sum, value) => sum + value, 0), 20);
  assert.equal(limits.length, 5);
});


test("keyword relevance gate removes unrelated Elysium matches and stale indexed noise", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T13:00:00.000Z");
  const source = "Parallel/Exa public web index + FxTwitter hydration";
  const snapshot = await buildSnapshot({
    now,
    previous: { posts: [{
      id: "old-noise", url: "https://x.com/Dune/status/old-noise",
      text: "Elysium is a Hyperliquid L2", handle: "Dune",
      createdAt: "2026-12-07T12:00:00.000Z", source, kind: "community-post"
    }] },
    keywords: [{
      id: "elysium", query: "Elysium", maxResults: 20,
      requireTextMatch: true,
      queryTerms: ["montra", "montraxyz", "montra.exchange", "enter_elysium"]
    }],
    searcher: async () => ({ provider: "parallel", hits: [{ id: "noise" }, { id: "good" }] }),
    hydrator: async hit => ({
      id: hit.id, url: `https://x.com/${hit.id}/status/${hit.id}`,
      text: hit.id === "noise" ? "Elysium is a Hyperliquid L2" : "Building with @Enter_Elysium and Montra",
      author: hit.id === "noise" ? "Dune" : "Builder",
      handle: hit.id === "noise" ? "Dune" : "builder",
      createdAt: "2026-12-07T12:30:00.000Z", source, kind: "community-post"
    }),
    fallbackFetcher: async () => ({ posts: [], errors: [] })
  });
  assert.deepEqual(snapshot.posts.map(post => post.id), ["good"]);
  assert.equal(snapshot.keywordPostCount, 1);
  assert.equal(snapshot.keywordHydratedCount, 1);
});


test("community author expansion keeps only original Montra-relevant timeline posts", async () => {
  const { fetchCommunityAuthorTimelines } = await import("../scripts/scan-x-pulse.mjs");
  const result = await fetchCommunityAuthorTimelines({
    now: new Date("2026-12-07T13:00:00.000Z"),
    posts: [
      { kind: "community-reply", handle: "alice" },
      { kind: "community-reply", handle: "bob" },
      { kind: "community-reply", handle: "MontraXYZ" }
    ],
    queryTerms: ["montra", "enter_elysium"],
    timelineFetcher: async path => {
      assert.match(path, /statuses\?count=20/);
      if (path.includes("alice")) return { results: [
        { id: "original", text: "Building a Montra analytics tool", created_at: "2026-12-07T12:00:00.000Z", author: { name: "Alice", screen_name: "alice" } },
        { id: "reply", text: "Montra is great", created_at: "2026-12-07T12:01:00.000Z", author: { name: "Alice", screen_name: "alice" }, replying_to: { screen_name: "someone", status: "1" } },
        { id: "noise", text: "Good morning", created_at: "2026-12-07T12:02:00.000Z", author: { name: "Alice", screen_name: "alice" } }
      ] };
      return { results: [] };
    }
  });
  assert.equal(result.authorsScanned, 2);
  assert.deepEqual(result.posts.map(post => post.id), ["original"]);
  assert.equal(result.posts[0].discoverySource, "community-author-timeline");
});

const test = require("node:test");
const assert = require("node:assert/strict");

test("scanner normalizes a public FxTwitter status", async () => {
  const { normalizeStatus } = await import("../scripts/scan-x-pulse.mjs");
  const post = normalizeStatus({
    id: "1234567890123456789",
    url: "https://x.com/example/status/1234567890123456789",
    text: "Montra is building on Elysium",
    created_at: "2026-12-07T09:00:00.000Z",
    likes: 12, reposts: 3, replies: 2,
    author: { name: "Example", screen_name: "example" }
  }, "Montra Elysium", "2026-12-07T10:00:00.000Z");
  assert.equal(post.id, "1234567890123456789");
  assert.equal(post.handle, "example");
  assert.equal(post.likes, 12);
  assert.equal(post.source, "FxTwitter / FxEmbed");
});

test("scanner skips tombstones and malformed statuses", async () => {
  const { normalizeStatus } = await import("../scripts/scan-x-pulse.mjs");
  assert.equal(normalizeStatus({ type: "tombstone" }, "Montra"), null);
  assert.equal(normalizeStatus({ id: "1", text: "missing timestamp" }, "Montra"), null);
});

test("scanner retains and deduplicates posts inside the rolling window", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T10:00:00.000Z");
  const previous = { posts: [{
    id: "42", url: "https://x.com/a/status/42", text: "Montra on Elysium",
    author: "A", handle: "a", createdAt: "2026-12-07T09:00:00.000Z", firstSeenAt: "2026-12-07T09:05:00.000Z"
  }] };
  const snapshot = await buildSnapshot({
    previous, now,
    fetcher: async () => [{
      id: "42", url: "https://x.com/a/status/42", text: "Montra on Elysium",
      created_at: "2026-12-07T09:00:00.000Z", author: { name: "A", screen_name: "a" }
    }]
  });
  assert.equal(snapshot.posts.length, 1);
  assert.equal(snapshot.posts[0].firstSeenAt, "2026-12-07T09:05:00.000Z");
  assert.equal(snapshot.status, "ok");
});

test("scanner refuses to publish if every upstream query fails", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  await assert.rejects(() => buildSnapshot({
    previous: { posts: [] }, now: new Date(),
    fetcher: async () => { throw new Error("upstream unavailable"); },
    fallbackFetcher: async () => ({ handlesSucceeded: 0, posts: [], errors: ["timeline unavailable"] })
  }), /fallback also failed/);
});


test("scanner falls back to a public account timeline and its replies when search is unavailable", async () => {
  const { buildSnapshot } = await import("../scripts/scan-x-pulse.mjs");
  const now = new Date("2026-12-07T10:00:00.000Z");
  const snapshot = await buildSnapshot({
    previous: { posts: [] }, now,
    fetcher: async () => { throw new Error("search disabled"); },
    fallbackFetcher: async () => ({
      handlesSucceeded: 1, errors: [],
      posts: [{
        id: "77", url: "https://x.com/community/status/77", text: "Reply about Montra",
        author: "Community", handle: "community", createdAt: "2026-12-07T09:50:00.000Z",
        kind: "community-reply", conversationRoot: "Official Montra post"
      }]
    })
  });
  assert.equal(snapshot.scanMode, "official-account-replies-fallback");
  assert.equal(snapshot.posts.length, 1);
  assert.equal(snapshot.posts[0].kind, "community-reply");
});

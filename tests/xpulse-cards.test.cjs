const test = require("node:test");
const assert = require("node:assert/strict");

test("recap stats normalize the published hourly scanner schema", async () => {
  const { normPost, eng } = await import("../src/xpulse/stats.js");
  const post = normPost({
    id: "123", url: "https://x.com/alice/status/123", author: "Alice",
    handle: "alice", avatar: "https://pbs.twimg.com/profile_images/a.jpg",
    createdAt: "2026-12-07T09:00:00.000Z", likes: 3, reposts: 2, replies: 1
  });
  assert.equal(post.handle, "alice");
  assert.equal(post.name, "Alice");
  assert.equal(post.likes, 3);
  assert.equal(eng(post), 9);
});

test("recap cards enforce minimum coverage and deduplicate posts", async () => {
  const { computeCards } = await import("../src/xpulse/stats.js");
  const now = Date.parse("2026-12-07T12:00:00.000Z");
  const small = Array.from({ length: 9 }, (_, i) => ({
    id: String(i), handle: "person" + i, author: "Person", text: "hello",
    createdAt: new Date(now - i * 1000).toISOString()
  }));
  assert.equal(computeCards(small, { now }).cards.length, 0);
  const enough = [...small, { ...small[0], id: "extra" }, small[1]];
  const result = computeCards(enough, { now });
  assert.equal(result.cards[0].meta.count, 10);
  assert.equal(result.cards[0].type, "cover");
});

test("recap excludes stale, future-dated and handle-less records", async () => {
  const { computeCards } = await import("../src/xpulse/stats.js");
  const now = Date.parse("2026-12-07T12:00:00.000Z");
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), handle: "voice" + i, createdAt: new Date(now - i * 1000).toISOString()
  }));
  rows.push({ id: "old", handle: "old", createdAt: "2026-12-01T00:00:00.000Z" });
  rows.push({ id: "future", handle: "future", createdAt: "2026-12-08T00:00:00.000Z" });
  rows.push({ id: "missing", createdAt: "2026-12-07T10:00:00.000Z" });
  assert.equal(computeCards(rows, { now }).cards[0].meta.count, 10);
});

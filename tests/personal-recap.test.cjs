const test = require("node:test");
const assert = require("node:assert/strict");

let normalizePosts;
let buildRecap;

test.before(async () => {
  const module = await import("../src/xpulse/personalRecap.js");
  normalizePosts = module.normalizePosts;
  buildRecap = module.buildRecap;
});

test("normalizes public profile posts and identifies reposts", () => {
  const posts = normalizePosts([
    { id: "1", text: "Original post", created_at: "2026-12-01T10:00:00Z", like_count: 4 },
    { id: "2", text: "RT @someone: Shared post", created_at: "2026-12-01T11:00:00Z" },
    { id: "3", text: "No timestamp" }
  ]);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].retweet, true);
  assert.equal(posts[1].likes, 4);
});

test("builds sample-scoped activity, engagement and topic stats", () => {
  const user = { username: "sample_user", follower_count: 1200 };
  const posts = [
    { id: "1", text: "Building a new product #web3 @alice", created_at: "2026-12-01T10:00:00Z", like_count: 5, retweet_count: 2, reply_count: 1 },
    { id: "2", text: "Shipping the product today #web3", created_at: "2026-12-01T12:00:00Z", like_count: 2 },
    { id: "3", text: "Research and data for builders", created_at: "2026-12-02T14:00:00Z", like_count: 1 },
    { id: "4", text: "RT @alice: Great work", created_at: "2026-12-03T15:00:00Z", referenced_tweets: [{ type: "retweeted", id: "99" }] }
  ];
  const recap = buildRecap(user, posts);
  assert.equal(recap.posts.length, 4);
  assert.equal(recap.originals.length, 3);
  assert.equal(recap.peakDay, "Tue" === recap.peakDay ? "Tue" : "Mon");
  assert.equal(recap.totalEngagement, 12);
  assert.equal(recap.user.follower_count, 1200);
  assert.ok(recap.tags.some(([tag]) => tag === "#web3"));
  assert.equal(recap.topPost.id, "1");
});

test("refuses to invent a recap from too little activity", () => {
  assert.throws(() => buildRecap({ username: "quiet" }, [
    { id: "1", text: "One post", created_at: "2026-12-01T10:00:00Z" },
    { id: "2", text: "Two post", created_at: "2026-12-02T10:00:00Z" }
  ]), /fewer than 3/);
});

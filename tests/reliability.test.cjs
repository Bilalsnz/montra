const test = require("node:test");
const assert = require("node:assert/strict");
const reliability = require("../reliability.js");

test("retries respect numeric and date Retry-After values", () => {
  assert.equal(reliability.retryDelay({ headers: { get: () => "2" } }, 0), 2000);
  assert.equal(reliability.retryDelay({ headers: { get: () => "not-a-date" } }, 1), 700);
});
test("market payloads accept supported arrays and reject malformed shapes", () => {
  assert.deepEqual(reliability.tokenRows({ tokens: [{ symbol: "AAA" }] }), [{ symbol: "AAA" }]);
  assert.deepEqual(reliability.tokenRows({ data: [{ symbol: "BBB" }] }), [{ symbol: "BBB" }]);
  assert.throws(() => reliability.tokenRows({ error: "offline" }), /unknown response shape/);
});
test("wallet validation accepts only 20-byte hexadecimal EVM addresses", () => {
  assert.equal(reliability.isAddress("0x" + "a".repeat(40)), true);
  assert.equal(reliability.isAddress("0x" + "g".repeat(40)), false);
  assert.equal(reliability.isAddress("0x123"), false);
});
test("trade event deduplication key includes transaction and log index", () => {
  assert.equal(reliability.eventKey({ transactionHash: "0xABC", logIndex: 4 }), "0xabc:4");
  assert.equal(reliability.eventKey({ txHash: "0xABC", log_index: 5 }), "0xabc:5");
  assert.equal(reliability.eventKey({ token: "0x1" }), null);
});
test("wallet result parsing distinguishes empty arrays from unavailable data", () => {
  assert.deepEqual(reliability.rows({ holdings: [] }, "holdings"), []);
  assert.deepEqual(reliability.rows({ trades: [] }, "trades"), []);
  assert.deepEqual(reliability.rows({ tokens: [], total: 0 }, "launches"), []);
  assert.equal(reliability.rows({ error: "offline" }, "holdings"), null);
});
test("stats validation rejects empty and malformed responses", () => {
  assert.equal(reliability.validStats({}), false);
  assert.equal(reliability.validStats({ stats: { volume24hUsd: 0 } }), true);
  assert.equal(reliability.validStats({ tokensLaunched: 195709, swaps: 0 }), true);
  assert.equal(reliability.validStats({ volume24hUsd: null }), false);
});
test("market and stats snapshots are stored independently and preserve timestamps", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(reliability.writeSnapshot(storage, "markets", [{ symbol: "AAA" }], "radar:", "2026-12-06T10:00:00.000Z"), true);
  assert.equal(reliability.writeSnapshot(storage, "stats", { volume24h: 12 }, "radar:", "2026-12-06T10:01:00.000Z"), true);
  assert.equal(reliability.readSnapshot(storage, "markets", "radar:").savedAt, "2026-12-06T10:00:00.000Z");
  assert.equal(reliability.readSnapshot(storage, "stats", "radar:").value.volume24h, 12);
  assert.equal(reliability.readSnapshot(storage, "missing", "radar:"), null);
  values.set("radar:broken", "{");
  assert.equal(reliability.readSnapshot(storage, "broken", "radar:"), null);
});
test("empty values are not rewritten as numeric zero by data validators", () => {
  assert.equal(reliability.validStats({ holders: null }), false);
  assert.equal(reliability.validStats({ holders: 0 }), true);
});

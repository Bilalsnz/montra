const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/stream.js");

async function probe(fetchImpl) {
  const originalFetch = global.fetch;
  global.fetch = fetchImpl;
  const headers = {};
  const res = {
    statusCode: 200,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; }
  };
  try {
    await handler({ method: "GET", query: { probe: "1" } }, res);
    return { status: res.statusCode, headers, body: JSON.parse(res.body) };
  } finally { global.fetch = originalFetch; }
}

test("stream probe confirms a valid SSE upstream", async () => {
  const result = await probe(async () => new Response("data: ping\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }));
  assert.equal(result.status, 200);
  assert.equal(result.body.status, "connected");
  assert.match(result.body.upstreamHost, /api\.montra/);
  assert.equal(result.headers["cache-control"], "no-store");
});
test("stream probe tries compatibility host after an invalid first response", async () => {
  let calls = 0;
  const result = await probe(async () => {
    calls++;
    if (calls === 1) return new Response("unavailable", { status: 502 });
    return new Response("data: ping\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.equal(result.body.status, "connected");
});
test("stream probe reports offline when neither upstream is an SSE source", async () => {
  const result = await probe(async () => new Response("unavailable", { status: 503 }));
  assert.equal(result.status, 503);
  assert.equal(result.body.status, "offline");
  assert.equal(result.body.retryable, true);
});

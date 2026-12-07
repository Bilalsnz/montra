const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const configuredApiUrl = process.env.MONTRA_API_URL;
delete process.env.MONTRA_API_URL;
const handler = require("../api/stream.js");
if (configuredApiUrl !== undefined) process.env.MONTRA_API_URL = configuredApiUrl;

function recorder({ backpressure = false } = {}) {
  const res = new EventEmitter();
  res.headers = {}; res.chunks = []; res.statusCode = 200;
  res.destroyed = false; res.headersSent = false;
  res.setHeader = (key, value) => { res.headers[key.toLowerCase()] = value; };
  res.flushHeaders = () => { res.headersSent = true; };
  res.write = chunk => { res.chunks.push(Buffer.from(chunk)); return !backpressure; };
  res.end = body => { if (body !== undefined) res.chunks.push(Buffer.from(body)); res.ended = true; };
  return res;
}
async function withFetch(fetchImpl, run) {
  const original = global.fetch;
  const originalApiUrl = process.env.MONTRA_API_URL;
  delete process.env.MONTRA_API_URL;
  global.fetch = fetchImpl;
  try { return await run(); }
  finally {
    global.fetch = original;
    if (originalApiUrl === undefined) delete process.env.MONTRA_API_URL;
    else process.env.MONTRA_API_URL = originalApiUrl;
  }
}
async function probe(fetchImpl) {
  return withFetch(fetchImpl, async () => {
    const res = recorder();
    await handler({ method: "GET", query: { probe: "1" }, headers: {} }, res);
    return { res, body: JSON.parse(Buffer.concat(res.chunks).toString()) };
  });
}

test("stream endpoint rejects non-GET requests", async () => {
  const res = recorder();
  await handler({ method: "POST", query: {}, headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "GET");
});
test("stream probe confirms a valid SSE upstream", async () => {
  const result = await probe(async () => new Response("data: ping\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }));
  assert.equal(result.res.statusCode, 200);
  assert.equal(result.body.status, "connected");
  assert.match(result.body.upstreamHost, /api\.montra/);
  assert.equal(result.res.headers["cache-control"], "no-store");
});
test("stream probe falls back to the compatibility host after primary failure", async () => {
  let calls = 0;
  const result = await probe(async () => {
    calls++;
    if (calls === 1) throw new Error("primary unavailable");
    return new Response("data: ping\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
  });
  assert.equal(result.res.statusCode, 200);
  assert.equal(calls, 2);
  assert.equal(result.body.upstreamHost, "api.montramarkets.xyz");
});
test("stream probe reports offline when neither upstream supports SSE", async () => {
  const result = await probe(async () => new Response("unavailable", { status: 503 }));
  assert.equal(result.res.statusCode, 503);
  assert.equal(result.body.status, "offline");
  assert.equal(result.body.retryable, true);
});
test("SSE proxy validates upstream, forwards Last-Event-ID and streams events", async () => {
  let calls = 0, lastEventId = null;
  await withFetch(async (_url, options) => {
    calls++; lastEventId = options.headers["Last-Event-ID"];
    if (calls === 1) return new Response("not SSE", { status: 200, headers: { "content-type": "application/json" } });
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("event: trade\ndata: {\"txHash\":\"0xabc\"}\n\n"));
        controller.close();
      }
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  }, async () => {
    const res = recorder();
    await handler({ method: "GET", query: {}, headers: { "last-event-id": "event-42" } }, res);
    assert.equal(calls, 2);
    assert.equal(lastEventId, "event-42");
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-type"], /text\/event-stream/);
    assert.match(Buffer.concat(res.chunks).toString(), /event: trade/);
    assert.equal(res.ended, true);
  });
});
test("SSE backpressure wait is released when the client closes", async () => {
  await withFetch(async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("data: first\n\n")); }
  }), { status: 200, headers: { "content-type": "text/event-stream" } }), async () => {
    const res = recorder({ backpressure: true });
    const running = handler({ method: "GET", query: {}, headers: {} }, res);
    await new Promise(resolve => setImmediate(resolve));
    res.destroyed = true; res.emit("close");
    await Promise.race([
      running,
      new Promise((_, reject) => setTimeout(() => reject(new Error("handler remained blocked after client close")), 500))
    ]);
  });
});

const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/montra.js");

async function invoke(query, fetchImpl) {
  const originalFetch = global.fetch;
  global.fetch = fetchImpl;
  const headers = {};
  const res = {
    statusCode: 200,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; }
  };
  try {
    await handler({ method: "GET", query }, res);
    return { status: res.statusCode, headers, body: JSON.parse(res.body) };
  } finally { global.fetch = originalFetch; }
}

test("proxy rejects arbitrary paths without contacting upstream", async () => {
  let calls = 0;
  const result = await invoke({ path: "https://attacker.example/" }, async () => { calls++; });
  assert.equal(result.status, 400);
  assert.equal(calls, 0);
  const malformedWallet = await invoke({ path: "/api/wallets/not-an-address/holdings" }, async () => { calls++; });
  assert.equal(malformedWallet.status, 400);
  assert.equal(calls, 0);
});
test("proxy retries HTTP 429 and returns a validated JSON envelope", async () => {
  let calls = 0;
  const result = await invoke({ path: "/api/tokens", limit: "9999", sort: "trending" }, async (url) => {
    calls++;
    if (calls === 1) return new Response("rate limited", { status: 429, headers: { "retry-after": "0", "content-type": "text/plain" } });
    assert.match(String(url), /limit=100/);
    return new Response(JSON.stringify({ tokens: [{ symbol: "AAA" }] }), { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.equal(result.body.data.tokens[0].symbol, "AAA");
  assert.equal(result.body.source, "Montra public API");
});
test("proxy does not cache upstream failures", async () => {
  const result = await invoke({ path: "/api/stats" }, async () => new Response("down", { status: 503, headers: { "content-type": "text/plain" } }));
  assert.equal(result.status, 503);
  assert.equal(result.headers["cache-control"], "no-store");
  assert.equal(result.body.retryable, true);
});
test("proxy refuses non-JSON upstream success responses", async () => {
  const result = await invoke({ path: "/api/stats" }, async () => new Response("<html>no</html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.equal(result.status, 503);
  assert.equal(result.body.retryable, true);
});

test("proxy permits only validated wallet and token read routes", async () => {
  const wallet = "0x000000000000000000000000000000000000dEaD";
  const token = "0x000000000000000000000000000000000000bEEF";
  const result = await invoke({ path: `/api/wallets/${wallet}/trades` }, async url => {
    assert.match(String(url), /\/api\/wallets\/0x000000000000000000000000000000000000dEaD\/trades$/i);
    return new Response(JSON.stringify({ trades: [] }), { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data.trades, []);
  const tokenResult = await invoke({ path: `/api/tokens/${token}/trades`, limit: "500" }, async url => {
    assert.match(String(url), /limit=200/);
    return new Response(JSON.stringify({ trades: [] }), { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.equal(tokenResult.status, 200);
});

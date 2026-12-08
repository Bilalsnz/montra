const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/post-studio.js");

test("validates topic and constrains supported options", () => {
  assert.match(handler._validate({ topic: "  Montra markets  ", length: "long", type: "builder", tone: "curious" }).topic, /Montra markets/);
  assert.equal(handler._validate({ topic: "hello", length: "invalid" }).length, "medium");
  assert.ok(handler._validate({ topic: " " }).error);
  assert.ok(handler._validate({ topic: "x".repeat(501) }).error);
});

test("prompt enforces no fabricated facts and requested length", () => {
  const prompt = handler._buildPrompt({ topic: "Explain the market", length: "short", type: "observation", tone: "natural" }, null);
  assert.match(prompt, /never invent token names, prices/);
  assert.match(prompt, /40–70 words/);
  assert.match(prompt, /Not available/);
});

test("prompt includes only supplied market context", () => {
  const prompt = handler._buildPrompt({ topic: "Discuss activity", length: "medium", type: "education", tone: "analytical" }, { fetchedAt: "2026-12-08T00:00:00Z", source: "Montra public API", data: { tokens: [] } });
  assert.match(prompt, /2026-12-08/);
  assert.match(prompt, /Montra public API/);
});

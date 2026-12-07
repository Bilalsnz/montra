const test = require("node:test");
const assert = require("node:assert/strict");
const { extractRulesVersion } = require("../scripts/campaign-source.cjs");

test("extracts Rules v9 from visible page text", () => {
  assert.equal(extractRulesVersion("<main><h2>Rules v9</h2></main>"), 9);
});

test("extracts a spelled-out rules version", () => {
  assert.equal(extractRulesVersion("<p>Rules Version 12</p>"), 12);
});

test("does not read rules text hidden in scripts", () => {
  assert.equal(extractRulesVersion('<script>const x = "Rules v5"</script><p>Welcome</p>'), null);
});

test("returns null when the fetched page has no version", () => {
  assert.equal(extractRulesVersion("<p>Season 2 is live</p>"), null);
});

test("uses the highest visible version when a page repeats older rules", () => {
  assert.equal(extractRulesVersion("<p>Rules v5 archived</p><p>Current Rules v9</p>"), 9);
});

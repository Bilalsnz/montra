const test = require("node:test");
const assert = require("node:assert/strict");
const intel = require("../composites-intel.js");

test("zero pool depth is numeric zero, not a truthy available depth", () => {
  assert.equal(intel.depthHype({pool:{depthHype:"0"}}),0);
  assert.equal(intel.depthHype({pool:{depthHype:0}}),0);
});
test("wei depth is converted to HYPE", () => {
  assert.equal(intel.depthHype({pool:{depthHype:"1500000000000000000"}}),1.5);
});
test("small positive and negative gaps remain visible for near-threshold classification", () => {
  const cfg={minPoolDepthHype:1};
  const item={pool:{premiumBps:70,depthHype:"2000000000000000000"},value:{usd:1,trusted:true,at:new Date().toISOString()}};
  assert.equal(intel.classifyOpportunity(item,cfg).status,"near");
  item.pool.premiumBps=-42;
  assert.equal(intel.classifyOpportunity(item,cfg).status,"near");
});
test("no pool and insufficient depth are classified separately", () => {
  assert.equal(intel.classifyOpportunity({pool:null,value:{}},{}).status,"no-pool");
  assert.equal(intel.classifyOpportunity({pool:{premiumBps:250,depthHype:"0"},value:{trusted:true,usd:1,at:new Date().toISOString()}},{minPoolDepthHype:1}).status,"insufficient-depth");
});
test("basket aggregation keys by token address rather than shared ticker", () => {
  const out=intel.aggregateBaskets([
    {address:"c1",legs:[{address:"0xaaa",symbol:"SAME",weightBps:5000},{address:"0xbbb",symbol:"SAME",weightBps:5000}]},
    {address:"c2",legs:[{address:"0xccc",symbol:"SAME",weightBps:10000}]}
  ]);
  assert.equal(out.assets.length,3);
  assert.equal(out.assets.reduce((n,a)=>n+a.count,0),3);
});
test("activity normalization includes liquidity and harvest events", () => {
  assert.equal(intel.normalizeEvent({type:"pool_buy"}).kind,"buy");
  assert.equal(intel.normalizeEvent({eventName:"LiquidityRemoved"}).kind,"remove");
  assert.equal(intel.normalizeEvent({kind:"harvest"}).kind,"harvest");
});
test("activity timestamps accept ISO and millisecond Unix time", () => {
  assert.ok(intel.eventSeconds({t:"2026-12-25T10:00:00Z"})>0);
  assert.equal(intel.eventSeconds({t:1800000000000}),1800000000);
});
test("HYPE wei amounts render as decimal token amounts", () => {
  assert.equal(intel.formatUnits("1250000000000000000",18),"1.25");
});

test("millisecond indexer timestamps are displayed as readable dates", () => {
  assert.match(intel.formatTimestamp(1798206857957), /2026/);
});

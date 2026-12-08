const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../api/daily-signal.js");

test("defaults to the previous UTC calendar day", () => {
  const now = new Date("2026-12-08T19:00:00.000Z");
  assert.equal(handler._previousUtcDate(now),"2026-12-07");
  assert.equal(handler._validate({},now).date,"2026-12-07");
});

test("rejects a date other than yesterday and constrains editions", () => {
  const now = new Date("2026-12-08T19:00:00.000Z");
  assert.equal(handler._validate({date:"2026-12-06"},now).error !== undefined,true);
  assert.equal(handler._validate({edition:"made-up"},now).edition,"full");
  assert.equal(handler._validate({edition:"thread"},now).edition,"thread");
});

test("builds a previous-day dataset and separates official posts, originals and replies", () => {
  const date = "2026-12-07";
  const pulse = {retrievedAt:"2026-12-08T00:10:00Z",posts:[
    {id:"1",handle:"MontraXYZ",createdAt:"2026-12-07T10:00:00Z",text:"Official update",kind:"official",url:"https://x.com/MontraXYZ/status/1"},
    {id:"2",handle:"builder",createdAt:"2026-12-07T11:00:00Z",text:"Community post",kind:"community-post"},
    {id:"3",handle:"reply",createdAt:"2026-12-07T12:00:00Z",text:"Reply",kind:"community-reply",conversationRoot:"Montra update"},
    {id:"4",handle:"builder",createdAt:"2026-12-08T01:00:00Z",text:"Today, exclude",kind:"community-post"}
  ]};
  const result = handler._buildPayload(date,pulse,{status:"partial",errors:["search unavailable"]},null,null);
  assert.equal(result.coverage.postsInWindow,3);
  assert.equal(result.coverage.officialPosts,1);
  assert.equal(result.coverage.communityOriginalPosts,1);
  assert.equal(result.coverage.communityReplies,1);
  assert.equal(result.replyExamples.length,1);
  assert.match(result.coverage.caveat,/not all of X/);
  assert.match(result.marketCaveat,/Do not infer/);
});

test("prompt prohibits fabricated facts and community-consensus claims", () => {
  const prompt = handler._buildPrompt({date:"2026-12-07",coverage:{caveat:"not all of X"},marketCaveat:"No history"}, "full");
  assert.match(prompt,/Never use outside knowledge or invent/);
  assert.match(prompt,/not all of X/);
  assert.match(prompt,/do not infer movers/i);
});

test("extracts final Interactions API text only", () => {
  assert.equal(handler._extractText({steps:[
    {type:"thought",summary:[{type:"text",text:"private thought"}]},
    {type:"model_output",content:[{type:"text",text:"Yesterday "},{type:"text",text:"in Montra."}]}
  ]}),"Yesterday in Montra.");
  assert.equal(handler._extractText({output_text:"  Recap ready. "}),"Recap ready.");
});

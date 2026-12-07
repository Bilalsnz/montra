(() => {
  const $ = (selector) => document.querySelector(selector);
  const form = $("#postStudioForm");
  if (!form) return;
  const KEY = "montra-radar:post-studio:usage:v1";
  const WINDOW_MS = 60 * 60 * 1000;
  const limit = 4;
  const remainingEl = $("#postStudioRemaining");
  const statusEl = $("#postStudioStatus");
  const generateBtn = $("#postStudioGenerate");
  const result = $("#postStudioResult");
  const output = $("#postStudioOutput");
  const wordCount = $("#postStudioWordCount");
  function usage() {
    try {
      const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter(Number.isFinite).filter(time => Date.now() - time < WINDOW_MS) : [];
    } catch { return []; }
  }
  function updateQuota() {
    const count = usage().length;
    remainingEl.textContent = Math.max(0, limit - count);
    generateBtn.disabled = count >= limit;
    if (count >= limit) statusEl.textContent = "Hourly browser allowance used. Your four-draft window resets as each draft reaches one hour old.";
  }
  function updateWords() {
    const words = output.value.trim() ? output.value.trim().split(/\s+/).length : 0;
    wordCount.textContent = words + (words === 1 ? " word" : " words");
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const topic = $("#postStudioTopic").value.trim();
    if (!topic) return;
    const used = usage();
    if (used.length >= limit) return updateQuota();
    generateBtn.disabled = true;
    generateBtn.textContent = "Generating…";
    statusEl.textContent = "Checking the latest available context and drafting your post…";
    try {
      const response = await fetch("/api/post-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          topic,
          type: $("#postStudioType").value,
          length: $("#postStudioLength").value,
          tone: $("#postStudioTone").value,
          useMarket: $("#postStudioUseMarket").checked
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Draft generation failed.");
      used.push(Date.now());
      localStorage.setItem(KEY, JSON.stringify(used));
      output.value = payload.draft;
      result.hidden = false;
      $("#postStudioSource").textContent = payload.marketContextUsed ? "MARKET SNAPSHOT INCLUDED" : "NO LIVE MARKET SNAPSHOT";
      updateWords();
      statusEl.textContent = "Draft ready. Edit it, verify every factual claim, then publish it yourself.";
    } catch (error) {
      statusEl.textContent = error.message || "Could not generate a draft. Please try again.";
    } finally {
      generateBtn.textContent = "✳ Generate draft ↗";
      updateQuota();
    }
  });
  output.addEventListener("input", updateWords);
  $("#postStudioCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      statusEl.textContent = "Draft copied. Give it a final fact-check before posting.";
    } catch {
      output.focus(); output.select();
      statusEl.textContent = "Select the draft and copy it manually.";
    }
  });
  $("#postStudioClear").addEventListener("click", () => { output.value = ""; result.hidden = true; updateWords(); });
  updateQuota();
})();

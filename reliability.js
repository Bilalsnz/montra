(function (root) {
  "use strict";
  function retryDelay(response, attempt, now = Date.now()) {
    const value = response?.headers?.get?.("retry-after");
    if (value) {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) return Math.min(10000, Math.max(0, seconds * 1000));
      const date = Date.parse(value);
      if (Number.isFinite(date)) return Math.min(10000, Math.max(0, date - now));
    }
    return Math.min(4000, 350 * Math.pow(2, attempt));
  }
  function tokenRows(payload) {
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.tokens)) return payload.tokens;
    if (Array.isArray(payload?.data)) return payload.data;
    if (Array.isArray(payload?.items)) return payload.items;
    throw new Error("The token endpoint returned an unknown response shape.");
  }
  function isAddress(value) {
    return /^0x[a-fA-F0-9]{40}$/.test(String(value || "").trim());
  }
  function eventKey(event) {
    const tx = event?.txHash || event?.transactionHash || event?.transaction_hash || event?.id;
    if (!tx) return null;
    const log = event?.logIndex ?? event?.log_index ?? "";
    return String(tx).toLowerCase() + ":" + String(log);
  }
  function rows(payload, key) {
    if (Array.isArray(payload)) return payload;
    for (const field of [key, "items", "tokens", "data"]) {
      if (Array.isArray(payload?.[field])) return payload[field];
    }
    return null;
  }
  function validStats(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    const source = payload.stats && typeof payload.stats === "object" ? payload.stats : payload;
    return ["tokens", "tokensLaunched", "launches", "totalTokens", "total", "holders", "totalHolders", "swaps", "trades", "volume24hUsd", "volume24h"]
      .some(key => source[key] !== undefined && source[key] !== null && source[key] !== "");
  }
  function readSnapshot(storage, key, prefix = "montra-radar:v1:") {
    try {
      const parsed = JSON.parse(storage.getItem(prefix + key) || "null");
      if (!parsed || typeof parsed.savedAt !== "string" || !Number.isFinite(Date.parse(parsed.savedAt)) || parsed.value == null) return null;
      return parsed;
    } catch { return null; }
  }
  function writeSnapshot(storage, key, value, prefix = "montra-radar:v1:", now = new Date().toISOString()) {
    if (value == null) return false;
    try { storage.setItem(prefix + key, JSON.stringify({ savedAt: now, value })); return true; }
    catch { return false; }
  }
  const api = { retryDelay, tokenRows, isAddress, eventKey, rows, validStats, readSnapshot, writeSnapshot };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MontraReliability = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

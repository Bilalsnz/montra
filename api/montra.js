const API_ORIGINS = ["https://api.montraxyz.com", "https://api.montramarkets.xyz"];
function getUpstreams() {
  let configured = null;
  try {
    const candidate = new URL(process.env.MONTRA_API_URL || "");
    if (candidate.protocol === "https:" && API_ORIGINS.includes(candidate.origin)) configured = candidate.origin;
  } catch {}
  return [...new Set([configured, ...API_ORIGINS].filter(Boolean))];
}
const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const ALLOWED = [
  /^\/api\/tokens$/,
  /^\/api\/tokens\/0x[a-fA-F0-9]{40}$/,
  /^\/api\/tokens\/0x[a-fA-F0-9]{40}\/(holders|liquidity)$/,
  /^\/api\/directory\/deepest$/,
  /^\/api\/directory\/tokens\/0x[a-fA-F0-9]{40}$/,
  /^\/api\/stats$/,
  /^\/api\/tokens\/0x[a-fA-F0-9]{40}\/trades$/,
  /^\/api\/wallets\/0x[a-fA-F0-9]{40}\/(holdings|trades|launches)$/
];
const QUERY_KEYS = new Set(["sort", "limit", "page", "search", "stage", "quote", "creator", "route", "before", "from", "to"]);
const SORT_VALUES = new Set(["trending", "volume", "mcap", "marketCap", "gainers", "new", "old", "holders", "progress", "graduated"]);
const ROUTE_VALUES = new Set(["holders", "creator", "splitter", "wallet"]);
const STAGE_VALUES = new Set(["new", "graduating", "graduated"]);

function json(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(body));
}
function retryDelay(header, attempt) {
  const value = String(header || "").trim();
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.min(3000, Math.max(0, seconds * 1000));
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.min(3000, Math.max(0, date - Date.now()));
  }
  return Math.min(1200, 250 * (2 ** attempt));
}
function validPath(path) {
  return ALLOWED.some(pattern => pattern.test(path));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" }, { Allow: "GET", "Cache-Control": "no-store" });
  const rawPath = typeof req.query.path === "string" ? req.query.path : "";
  if (!validPath(rawPath)) return json(res, 400, { error: "Unsupported Montra API path" }, { "Cache-Control": "no-store" });

  const query = new URLSearchParams();
  for (const key of QUERY_KEYS) {
    const value = req.query[key];
    if (typeof value !== "string" || value.length > 120) continue;
    if (key === "limit" || key === "page" || key === "before" || key === "from" || key === "to") {
      if (!/^\d{1,16}$/.test(value) || Number(value) < 1) continue;
      const cap = key === "limit" ? (rawPath === "/api/tokens" ? 100 : rawPath === "/api/directory/deepest" ? 50 : 200) : Number.MAX_SAFE_INTEGER;
      query.set(key, String(Math.min(Number(value), cap)));
    } else if (key === "sort") {
      if (SORT_VALUES.has(value)) query.set(key, value);
    } else if (key === "stage") {
      if (STAGE_VALUES.has(value)) query.set(key, value);
    } else if (key === "route") {
      if (ROUTE_VALUES.has(value)) query.set(key, value);
    } else if (key === "quote" || key === "creator") {
      if (ADDRESS.test(value)) query.set(key, value.toLowerCase());
    } else {
      query.set(key, value);
    }
  }
  const suffix = query.size ? "?" + query.toString() : "";
  const isSlowSummary = rawPath === "/api/stats" || /\/(holdings|launches)$/.test(rawPath);
  const cacheSeconds = isSlowSummary ? 30 : 10;
  const cacheHeaders = {
    "Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=60`,
    "CDN-Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=60`,
    "Vary": "Accept"
  };

  let lastError = null;
  for (const host of getUpstreams()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const upstream = await fetch(host + rawPath + suffix, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal
        });
        if (upstream.status === 429 || upstream.status === 408 || upstream.status >= 500) {
          lastError = new Error(`${host} returned HTTP ${upstream.status}`);
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, retryDelay(upstream.headers.get("retry-after"), attempt)));
          continue;
        }
        if (!upstream.ok) {
          lastError = new Error(`${host} returned HTTP ${upstream.status}`);
          break;
        }
        const contentType = upstream.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("json")) {
          lastError = new Error(`${host} returned a non-JSON response`);
          break;
        }
        const payload = await upstream.json();
        if (payload === null || typeof payload !== "object") {
          lastError = new Error(`${host} returned an invalid JSON payload`);
          break;
        }
        return json(res, 200, {
          data: payload,
          source: "Montra public API",
          upstreamHost: new URL(host).host,
          fetchedAt: new Date().toISOString()
        }, cacheHeaders);
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 250));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  const timedOut = lastError?.name === "AbortError";
  return json(res, 503, {
    error: "Montra upstream is temporarily unavailable",
    detail: timedOut ? "Upstream request timed out" : String(lastError?.message || "Connection failed"),
    retryable: true
  }, { "Cache-Control": "no-store", "Retry-After": "10" });
};

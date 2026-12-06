const UPSTREAMS = ["https://api.montraxyz.com", "https://api.montramarkets.xyz"];
const ALLOWED = [
  /^\/api\/tokens$/,
  /^\/api\/stats$/,
  /^\/api\/wallets\/0x[a-fA-F0-9]{40}\/(?:holdings|trades|launches)$/
];
const QUERY_KEYS = new Set(["sort", "limit", "page", "search", "stage", "quote"]);
const SORT_VALUES = new Set(["trending", "volume", "marketCap", "gainers", "newest"]);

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

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" }, { Allow: "GET", "Cache-Control": "no-store" });
  const rawPath = typeof req.query.path === "string" ? req.query.path : "";
  if (!ALLOWED.some(pattern => pattern.test(rawPath))) return json(res, 400, { error: "Unsupported Montra API path" }, { "Cache-Control": "no-store" });

  const query = new URLSearchParams();
  for (const key of QUERY_KEYS) {
    const value = req.query[key];
    if (typeof value !== "string" || value.length > 120) continue;
    if (key === "limit" || key === "page") {
      if (!/^\d{1,4}$/.test(value) || Number(value) < 1) continue;
      query.set(key, String(Math.min(Number(value), key === "limit" ? 100 : 10000)));
    } else if (key === "sort") {
      if (SORT_VALUES.has(value)) query.set(key, value);
    } else query.set(key, value);
  }
  const suffix = query.size ? "?" + query.toString() : "";
  const cacheSeconds = rawPath === "/api/stats" ? 30 : 15;
  const cacheHeaders = {
    "Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=120`,
    "CDN-Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=120`,
    "Vary": "Accept"
  };

  let lastError = null;
  for (const host of UPSTREAMS) {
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

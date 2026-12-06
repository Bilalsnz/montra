const UPSTREAMS = ["https://api.montraxyz.com", "https://api.montramarkets.xyz"];
const ALLOWED = [
  new RegExp("^/api/tokens$"),
  new RegExp("^/api/stats$"),
  new RegExp("^/api/wallets/0x[a-fA-F0-9]{40}/(?:holdings|trades|launches)$")
];

function json(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" }, { Allow: "GET" });
  const rawPath = typeof req.query.path === "string" ? req.query.path : "";
  if (!ALLOWED.some((pattern) => pattern.test(rawPath))) {
    return json(res, 400, { error: "Unsupported Montra API path" });
  }

  const query = new URLSearchParams();
  for (const key of ["sort", "limit", "page", "search", "stage", "quote"]) {
    const value = req.query[key];
    if (typeof value === "string" && value.length <= 120) query.set(key, value);
  }
  const suffix = query.size ? "?" + query.toString() : "";
  const cacheSeconds = rawPath === "/api/stats" ? 45 : 20;
  const cacheHeaders = {
    "Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=180`,
    "CDN-Cache-Control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=180`,
    "Vary": "Accept"
  };

  let lastError;
  for (const host of UPSTREAMS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const upstream = await fetch(host + rawPath + suffix, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal
        });
        if (upstream.status === 429 || upstream.status >= 500) {
          lastError = new Error(`${host} returned HTTP ${upstream.status}`);
          const retryAfter = Number(upstream.headers.get("retry-after"));
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfter > 0 ? retryAfter * 1000 : 350, 2000)));
          continue;
        }
        if (!upstream.ok) {
          lastError = new Error(`${host} returned HTTP ${upstream.status}`);
          break;
        }
        const contentType = upstream.headers.get("content-type") || "";
        if (!contentType.includes("json")) {
          lastError = new Error(`${host} returned a non-JSON response`);
          break;
        }
        const payload = await upstream.json();
        return json(res, 200, {
          data: payload,
          source: "Montra public API",
          upstreamHost: new URL(host).host,
          fetchedAt: new Date().toISOString()
        }, cacheHeaders);
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return json(res, 503, {
    error: "Montra upstream is temporarily unavailable",
    detail: lastError?.name === "AbortError" ? "Upstream request timed out" : String(lastError?.message || "Connection failed"),
    retryable: true
  }, { "Cache-Control": "no-store", "Retry-After": "10" });
};

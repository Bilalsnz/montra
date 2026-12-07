const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 6;
const CACHE_SECONDS = 900;

function reply(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(body));
}

function allowRequest(ip) {
  const now = Date.now();
  const store = globalThis.__xfetchRateLimits || (globalThis.__xfetchRateLimits = new Map());
  const current = store.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    store.set(ip, { startedAt: now, count: 1 });
    if (store.size > 500) {
      for (const [key, value] of store) if (now - value.startedAt >= WINDOW_MS) store.delete(key);
    }
    return true;
  }
  if (current.count >= MAX_REQUESTS_PER_WINDOW) return false;
  current.count += 1;
  return true;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return reply(res, 405, { error: "Method not allowed" }, { "Cache-Control": "no-store" });
  }

  const username = String(req.query.username || "").replace(/^@/, "").trim();
  if (!/^[A-Za-z0-9_]{1,15}$/.test(username)) {
    return reply(res, 400, { error: "Enter a valid public X username (1–15 letters, numbers or underscores)." }, { "Cache-Control": "no-store" });
  }

  const key = process.env.XFETCH_API_KEY;
  if (!key) return reply(res, 503, { error: "Personal recap is not configured yet. The site owner must add XFETCH_API_KEY in Vercel." }, { "Cache-Control": "no-store" });

  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = forwarded || String(req.headers["x-real-ip"] || "unknown");
  if (!allowRequest(ip)) {
    return reply(res, 429, { error: "Too many recap requests from this connection. Please wait 15 minutes before trying again." }, { "Cache-Control": "no-store", "Retry-After": "900" });
  }

  const url = "https://api.xfetch.io/v1/profiles/by-username/" + encodeURIComponent(username);
  try {
    const upstream = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(12000)
    });
    const payload = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const status = [400, 401, 402, 404, 429, 503].includes(upstream.status) ? upstream.status : 502;
      return reply(res, status, {
        error: payload?.error?.message || "The X data provider could not complete this profile lookup.",
        code: payload?.error?.code || "xfetch_error",
        requestId: payload?.error?.request_id || payload?.meta?.request_id || null
      }, { "Cache-Control": "no-store", ...(upstream.headers.get("retry-after") ? { "Retry-After": upstream.headers.get("retry-after") } : {}) });
    }

    const data = payload?.data;
    if (!data?.user || !Array.isArray(data.recent_tweets)) {
      return reply(res, 502, { error: "The provider returned an unexpected profile response. No recap was generated.", code: "unexpected_response_shape" }, { "Cache-Control": "no-store" });
    }

    const credits = payload.meta?.credits || null;
    return reply(res, 200, {
      data: { user: data.user, recent_tweets: data.recent_tweets },
      meta: { request_id: payload.meta?.request_id || null, credits: credits },
      fetchedAt: new Date().toISOString(),
      source: "xfetch public profile workflow"
    }, {
      "Cache-Control": "public, s-maxage=" + CACHE_SECONDS + ", stale-while-revalidate=1800",
      "CDN-Cache-Control": "public, s-maxage=" + CACHE_SECONDS + ", stale-while-revalidate=1800",
      "Vary": "Accept"
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return reply(res, 503, { error: timedOut ? "The profile lookup timed out. Please try again later." : "The X data provider is temporarily unavailable.", code: "upstream_unavailable" }, { "Cache-Control": "no-store", "Retry-After": "30" });
  }
};

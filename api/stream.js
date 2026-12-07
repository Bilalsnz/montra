async function probeStream(res) {
  let lastError = null;
  for (const url of UPSTREAMS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, { headers: { Accept: "text/event-stream" }, signal: controller.signal });
      const valid = response.ok && (response.headers.get("content-type") || "").includes("text/event-stream") && !!response.body;
      await response.body?.cancel().catch(() => {});
      if (valid) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        return res.end(JSON.stringify({ status: "connected", upstreamHost: new URL(url).host, checkedAt: new Date().toISOString() }));
      }
      lastError = new Error("Upstream did not return a valid event stream");
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }
  res.statusCode = 503;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify({ status: "offline", retryable: true, detail: lastError?.name === "AbortError" ? "Stream probe timed out" : String(lastError?.message || "Stream unavailable") }));
}

const API_ORIGINS = ["https://api.montramarkets.xyz", "https://api.montraxyz.com"];
function getStreamUpstreams() {
  let configured = null;
  try {
    const candidate = new URL(process.env.MONTRA_API_URL || "");
    if (candidate.protocol === "https:" && API_ORIGINS.includes(candidate.origin)) configured = candidate.origin;
  } catch {}
  return [...new Set([configured, ...API_ORIGINS].filter(Boolean))].map(origin => origin + "/api/stream");
}
const UPSTREAMS = getStreamUpstreams();

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.end("Method not allowed");
  }

  if (req.query?.probe === "1") return probeStream(res);

  const controller = new AbortController();
  let reader = null;
  let closed = false;
  res.on("close", () => {
    closed = true;
    controller.abort();
    if (reader) reader.cancel().catch(() => {});
  });

  try {
    const headers = { Accept: "text/event-stream", "Cache-Control": "no-cache" };
    if (req.headers["last-event-id"]) headers["Last-Event-ID"] = String(req.headers["last-event-id"]).slice(0, 256);
    let upstream = null;
    let lastError = null;

    for (const url of UPSTREAMS) {
      if (controller.signal.aborted) return;
      const attemptController = new AbortController();
      const abortAttempt = () => attemptController.abort();
      controller.signal.addEventListener("abort", abortAttempt, { once: true });
      const connectTimeout = setTimeout(() => attemptController.abort(), 10000);
      try {
        const candidate = await fetch(url, { headers, signal: attemptController.signal });
        clearTimeout(connectTimeout);
        const type = candidate.headers.get("content-type") || "";
        if (candidate.ok && candidate.body && type.includes("text/event-stream")) {
          upstream = candidate;
          controller.signal.removeEventListener("abort", abortAttempt);
          break;
        }
        lastError = new Error("Upstream did not return a valid event stream");
        await candidate.body?.cancel().catch(() => {});
      } catch (error) {
        clearTimeout(connectTimeout);
        lastError = error;
        if (controller.signal.aborted) break;
      } finally {
        controller.signal.removeEventListener("abort", abortAttempt);
      }
    }

    if (!upstream) {
      if (closed || res.destroyed) return;
      res.statusCode = 502;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.end(lastError?.name === "AbortError" ? "Montra stream connection timed out" : "Montra trade stream unavailable");
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    reader = upstream.body.getReader();
    while (!closed && !res.destroyed) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) {
        // A disconnected client may never emit "drain". Release the reader wait
        // on either signal so serverless work is not left hanging.
        await new Promise(resolve => {
          const finish = () => {
            res.removeListener("drain", finish);
            res.removeListener("close", finish);
            resolve();
          };
          res.once("drain", finish);
          res.once("close", finish);
        });
      }
    }
    if (!res.destroyed) res.end();
  } catch (error) {
    if (!res.headersSent && !res.destroyed) {
      res.statusCode = 502;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end("Unable to connect to Montra trade stream");
    } else if (!res.destroyed) res.end();
  } finally {
    if (reader) reader.cancel().catch(() => {});
  }
};

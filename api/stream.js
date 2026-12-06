const UPSTREAMS = ["https://api.montraxyz.com/api/stream", "https://api.montramarkets.xyz/api/stream"];

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.end("Method not allowed");
  }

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
        await new Promise(resolve => res.once("drain", resolve));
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

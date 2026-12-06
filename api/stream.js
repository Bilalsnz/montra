const UPSTREAM = "https://api.montramarkets.xyz/api/stream";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET");
    return res.end("Method not allowed");
  }
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    const headers = { Accept: "text/event-stream", "Cache-Control": "no-cache" };
    if (req.headers["last-event-id"]) headers["Last-Event-ID"] = req.headers["last-event-id"];
    const upstream = await fetch(UPSTREAM, { headers, signal: controller.signal });
    if (!upstream.ok || !upstream.body) {
      res.statusCode = upstream.status || 502;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.end("Montra trade stream unavailable");
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done || res.destroyed) break;
      if (!res.write(Buffer.from(value))) await new Promise((resolve) => res.once("drain", resolve));
    }
    if (!res.destroyed) res.end();
  } catch (error) {
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Unable to connect to Montra trade stream");
    } else if (!res.destroyed) res.end();
  }
};

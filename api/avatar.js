const ALLOWED_HOSTS = new Set(["pbs.twimg.com", "abs.twimg.com"]);
const MAX_BYTES = 2 * 1024 * 1024;

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  let url;
  try { url = new URL(String(req.query.u || "")); }
  catch { return res.status(400).end(); }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname) || url.username || url.password)
    return res.status(400).end();

  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error", headers: { Accept: "image/avif,image/webp,image/png,image/jpeg" } });
    if (!upstream.ok) return res.status(502).end();
    const type = String(upstream.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(type)) return res.status(415).end();
    const declared = Number(upstream.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) return res.status(413).end();
    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return res.status(413).end();
    res.setHeader("Content-Type", type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).send(bytes);
  } catch {
    return res.status(502).end();
  }
};

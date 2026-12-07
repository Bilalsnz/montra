function extractRulesVersion(html) {
  if (typeof html !== "string") return null;
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
  const match = text.match(/\brules?\s*(?:version\s*)?(?:v\s*)?(\d{1,3})\b/i)
    || html.match(/\brules?[-_ ]?(?:version[-_ ]?)?v?(\d{1,3})\b/i);
  return match ? Number(match[1]) : null;
}

module.exports = { extractRulesVersion };

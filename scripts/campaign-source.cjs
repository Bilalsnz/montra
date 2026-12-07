function extractRulesVersion(html) {
  if (typeof html !== "string") return null;
  const visibleText = html
    .replace(/<script\\b[^>]*>[\\s\\S]*?<\\/script>/gi, " ")
    .replace(/<style\\b[^>]*>[\\s\\S]*?<\\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\\s+/g, " ");
  const pattern = /\\brules?\\s*(?:version\\s*)?(?:v\\s*)?(\\d{1,3})\\b/gi;
  const matches = [...visibleText.matchAll(pattern), ...html.matchAll(pattern)]
    .map(match => Number(match[1]))
    .filter(Number.isInteger);
  return matches.length ? Math.max(...matches) : null;
}

module.exports = { extractRulesVersion };

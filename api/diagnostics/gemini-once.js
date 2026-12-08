const MODEL = "gemini-3.5-flash-lite";
const MODEL_LIST_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const FACTS = [
  { id: "F001", label: "new token launches", value: 12 },
  { id: "F002", label: "daily trading volume in USD", value: 3456789 },
  { id: "F003", label: "tracked asset change in percent", value: 18.4 }
];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.end(JSON.stringify(body));
}
function extractText(payload) {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  return steps.filter(step => step?.type === "model_output")
    .flatMap(step => Array.isArray(step.content) ? step.content : [])
    .filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text).join("").trim();
}
function validateOutput(output) {
  const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const missingFactIds = lines.filter(line => !/\[F00[1-3]\]/.test(line));
  const withoutIds = output.replace(/\[F00[1-3]\]/g, "");
  const numericValues = [...withoutIds.matchAll(/\b\d[\d,]*(?:\.\d+)?\b/g)].map(match => match[0].replace(/,/g, ""));
  const allowed = new Set(["12", "3456789", "18.4"]);
  const unsupportedNumbers = numericValues.filter(value => !allowed.has(value));
  return {
    everyLineReferencesFact: lines.length > 0 && missingFactIds.length === 0,
    missingFactIdLines: missingFactIds.length,
    numericValues,
    unsupportedNumbers,
    valid: lines.length > 0 && missingFactIds.length === 0 && unsupportedNumbers.length === 0
  };
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const expected = process.env.MONTRA_GEMINI_DIAG_TOKEN;
  const supplied = typeof req.query?.token === "string" ? req.query.token : "";
  if (!expected || supplied !== expected) return send(res, 404, { error: "Not found" });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return send(res, 503, { error: "GEMINI_API_KEY is not configured in this environment." });

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const result = { model: MODEL, fixedFacts: FACTS, modelListHttpStatus: null, modelListed: false, modelListError: null, generationHttpStatus: null, latencyMs: null, output: null, validation: null, generationError: null };

  try {
    const listResponse = await fetch(MODEL_LIST_URL, {
      headers: { "x-goog-api-key": apiKey, accept: "application/json" },
      signal: controller.signal
    });
    result.modelListHttpStatus = listResponse.status;
    const listPayload = await listResponse.json().catch(() => null);
    if (!listResponse.ok) {
      result.modelListError = listPayload?.error?.message || "Gemini model list request failed.";
      return send(res, 502, result);
    }
    const models = Array.isArray(listPayload?.models) ? listPayload.models : [];
    const listed = models.find(item => item.name === "models/" + MODEL || item.name?.endsWith("/" + MODEL));
    result.modelListed = Boolean(listed);
    result.modelListCount = models.length;
    result.listedModelId = listed?.name || null;
    if (!listed) {
      result.modelListError = "The configured model was not present in the API model list.";
      return send(res, 502, result);
    }

    const prompt = [
      "You are testing a fact-grounded daily briefing generator.",
      "Use only the three facts below. Do not add context, assumptions, dates, comparisons, recommendations, or any other numbers.",
      "Write exactly three short lines, one sentence per line. Each line must end with the matching fact ID in square brackets.",
      "Use the exact numeric values as written; do not round, convert units, or add numbered bullets.",
      JSON.stringify(FACTS)
    ].join("\n\n");
    const generationStarted = Date.now();
    const generationResponse = await fetch(INTERACTIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        input: prompt,
        store: false,
        generation_config: { temperature: 0, max_output_tokens: 300, thinking_level: "minimal" }
      })
    });
    result.generationHttpStatus = generationResponse.status;
    const generationPayload = await generationResponse.json().catch(() => null);
    result.latencyMs = Date.now() - generationStarted;
    if (!generationResponse.ok) {
      result.generationError = generationPayload?.error?.message || "Gemini generation request failed.";
      return send(res, 502, result);
    }
    if (generationPayload?.status === "incomplete" || generationPayload?.status === "failed") {
      result.generationError = generationPayload?.error?.message || "Gemini did not complete the test generation.";
      return send(res, 502, result);
    }
    result.output = extractText(generationPayload);
    result.validation = validateOutput(result.output || "");
    result.totalElapsedMs = Date.now() - started;
    return send(res, 200, result);
  } catch (error) {
    result.totalElapsedMs = Date.now() - started;
    result.generationError = error.name === "AbortError" ? "Diagnostic timed out after 30 seconds." : error.message;
    return send(res, error.name === "AbortError" ? 504 : 502, result);
  } finally {
    clearTimeout(timer);
  }
};

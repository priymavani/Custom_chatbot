import "server-only";

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === "") return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return defaultValue;
}

function parsePositiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const num = Number.parseInt(value, 10);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeLocaleParam(value, fallback, pattern = /^[a-zA-Z]{2}$/) {
  const trimmed = String(value || "").trim().toLowerCase();
  if (!trimmed || !pattern.test(trimmed)) return fallback;
  return trimmed;
}

export const SERPAPI_BASE_URL = "https://serpapi.com/search.json";

export function getSearchConfig() {
  const apiKey = process.env.SERPAPI_API_KEY ? process.env.SERPAPI_API_KEY.trim() : "";
  const hasApiKey = Boolean(apiKey);
  const webSearchFlag = parseBoolean(process.env.WEB_SEARCH_ENABLED, true);
  const imageSearchFlag = parseBoolean(process.env.IMAGE_SEARCH_ENABLED, true);
  const guestWebSearchFlag = parseBoolean(process.env.GUEST_WEB_SEARCH_ENABLED, false);

  return {
    provider: "SerpAPI",
    apiKey,
    hasApiKey,
    endpoint: SERPAPI_BASE_URL,
    webSearchEnabled: hasApiKey && webSearchFlag,
    imageSearchEnabled: hasApiKey && imageSearchFlag,
    webSearchFlag,
    imageSearchFlag,
    guestWebSearchEnabled: hasApiKey && guestWebSearchFlag && webSearchFlag,
    guestImageSearchEnabled: hasApiKey && guestWebSearchFlag && imageSearchFlag,
    maxSearchResults: parsePositiveInt(process.env.SEARCH_MAX_RESULTS, 5, { min: 1, max: 10 }),
    maxImageResults: parsePositiveInt(process.env.IMAGE_MAX_RESULTS, 6, { min: 1, max: 12 }),
    searchCacheTtlMinutes: parsePositiveInt(process.env.SEARCH_CACHE_TTL_MINUTES, 60, {
      min: 1,
      max: 10080,
    }),
    imageCacheTtlMinutes: parsePositiveInt(process.env.IMAGE_CACHE_TTL_MINUTES, 1440, {
      min: 1,
      max: 43200,
    }),
    monthlyLimit: parsePositiveInt(process.env.SEARCH_MONTHLY_LIMIT, 250, {
      min: 1,
      max: 1000000,
    }),
    defaultHl: sanitizeLocaleParam(process.env.SEARCH_DEFAULT_HL, "en", /^[a-z]{2}(-[a-z]{2})?$/i),
    defaultGl: sanitizeLocaleParam(process.env.SEARCH_DEFAULT_GL, "in", /^[a-z]{2}$/i),
    serpTimeoutMs: parsePositiveInt(process.env.TOOL_TIMEOUT_MS, 15000, {
      min: 1000,
      max: 60000,
    }),
  };
}

export function getToolConfig() {
  return {
    maxToolRounds: parsePositiveInt(process.env.AI_MAX_TOOL_ROUNDS, 2, { min: 1, max: 5 }),
    maxToolCalls: parsePositiveInt(process.env.AI_MAX_TOOL_CALLS, 3, { min: 1, max: 10 }),
    toolTimeoutMs: parsePositiveInt(process.env.TOOL_TIMEOUT_MS, 15000, {
      min: 1000,
      max: 60000,
    }),
    overallDeadlineMs: parsePositiveInt(process.env.AI_OVERALL_DEADLINE_MS, 60000, {
      min: 10000,
      max: 120000,
    }),
    maxToolQueryLength: 300,
    maxToolResultChars: 12000,
  };
}

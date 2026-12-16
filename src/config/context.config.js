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

function parseFloatInRange(value, fallback, { min = 0, max = 1 } = {}) {
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export const VALID_RETRIEVAL_MODES = ["hybrid", "semantic", "keyword"];

export function getContextConfig() {
  const advancedContextEnabled = parseBoolean(
    process.env.ADVANCED_CONTEXT_ENABLED,
    true
  );
  const embeddingsEnabled = parseBoolean(process.env.EMBEDDINGS_ENABLED, true);
  const semanticFlag = parseBoolean(process.env.SEMANTIC_RETRIEVAL_ENABLED, true);
  const rawMode = String(process.env.SEMANTIC_RETRIEVAL_MODE || "hybrid")
    .trim()
    .toLowerCase();
  const retrievalMode = VALID_RETRIEVAL_MODES.includes(rawMode) ? rawMode : "hybrid";

  return {
    advancedContextEnabled,
    recentMessageLimit: parsePositiveInt(process.env.CONTEXT_RECENT_MESSAGE_LIMIT, 20, {
      min: 4,
      max: 60,
    }),
    safetyMarginTokens: parsePositiveInt(process.env.CONTEXT_SAFETY_MARGIN_TOKENS, 256, {
      min: 0,
      max: 2000,
    }),
    summarizationEnabled:
      advancedContextEnabled &&
      parseBoolean(process.env.CONTEXT_SUMMARIZATION_ENABLED, true),
    summaryTriggerMessageCount: parsePositiveInt(
      process.env.SUMMARY_TRIGGER_MESSAGE_COUNT,
      24,
      { min: 6, max: 200 }
    ),
    summaryMaxOutputTokens: parsePositiveInt(process.env.SUMMARY_MAX_OUTPUT_TOKENS, 512, {
      min: 128,
      max: 1500,
    }),
    summaryContextTokenBudget: parsePositiveInt(
      process.env.SUMMARY_CONTEXT_TOKEN_BUDGET,
      600,
      { min: 150, max: 2000 }
    ),
    summaryKeepRecentMessages: parsePositiveInt(
      process.env.SUMMARY_KEEP_RECENT_MESSAGES,
      12,
      { min: 4, max: 40 }
    ),
    summaryTimeoutMs: parsePositiveInt(process.env.SUMMARY_TIMEOUT_MS, 12000, {
      min: 2000,
      max: 30000,
    }),
    embeddingsEnabled,
    embeddingProvider: String(process.env.EMBEDDING_PROVIDER || "local").trim() || "local",
    embeddingModel:
      String(process.env.EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2").trim() ||
      "Xenova/all-MiniLM-L6-v2",
    embeddingDimensions: parsePositiveInt(process.env.EMBEDDING_DIMENSIONS, 384, {
      min: 64,
      max: 2048,
    }),
    embeddingTimeoutMs: parsePositiveInt(process.env.EMBEDDING_TIMEOUT_MS, 15000, {
      min: 1000,
      max: 60000,
    }),
    embeddingMaxTextLength: parsePositiveInt(
      process.env.EMBEDDING_MAX_TEXT_LENGTH,
      4000,
      { min: 200, max: 12000 }
    ),
    semanticRetrievalEnabled: embeddingsEnabled && semanticFlag,
    semanticRetrievalMode: retrievalMode,
    semanticRetrievalTopK: parsePositiveInt(process.env.SEMANTIC_RETRIEVAL_TOP_K, 5, {
      min: 1,
      max: 25,
    }),
    semanticSimilarityThreshold: parseFloatInRange(
      process.env.SEMANTIC_SIMILARITY_THRESHOLD,
      0.5,
      { min: 0, max: 0.99 }
    ),
    historicalContextTokenBudget: parsePositiveInt(
      process.env.HISTORICAL_CONTEXT_TOKEN_BUDGET,
      800,
      { min: 100, max: 3000 }
    ),
    historicalCandidateLimit: parsePositiveInt(
      process.env.HISTORICAL_CANDIDATE_LIMIT,
      100,
      { min: 10, max: 500 }
    ),
    atlasVectorSearchEnabled: parseBoolean(
      process.env.ATLAS_VECTOR_SEARCH_ENABLED,
      false
    ),
    atlasMemoryVectorIndex:
      String(process.env.ATLAS_MEMORY_VECTOR_INDEX || "memory_vector_index").trim() ||
      "memory_vector_index",
    atlasHistoryVectorIndex:
      String(process.env.ATLAS_HISTORY_VECTOR_INDEX || "history_vector_index").trim() ||
      "history_vector_index",
    crossChatHistoryDefault: parseBoolean(process.env.CROSS_CHAT_HISTORY_ENABLED, false),
    inspectorEnabled: parseBoolean(process.env.AI_INSPECTOR_ENABLED, true),
    inspectorRetentionDays: parsePositiveInt(
      process.env.AI_INSPECTOR_RETENTION_DAYS,
      7,
      { min: 1, max: 90 }
    ),
  };
}

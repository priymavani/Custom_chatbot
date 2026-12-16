import "server-only";

const HISTORICAL_RECALL_PATTERNS = [
  /\b(earlier chat|previous chat|previous conversation|last time|before we|what did we|which database did we|remember when we|past project|old conversation)\b/i,
  /\b(in another conversation|from earlier|historically|previously decided|we agreed|we chose)\b/i,
];

export function isHistoricalRecallRequest(query) {
  const text = String(query || "").trim();
  if (!text) return false;
  return HISTORICAL_RECALL_PATTERNS.some((rx) => rx.test(text));
}

/**
 * Computes deterministic layer weights depending on the request intent.
 * Historical recall turns elevate cross-chat history & summary share while
 * mandatory server rules + latest message always remain top priority.
 */
export function resolveContextPriorityWeights({
  query = "",
  hasSummary = false,
  hasMemories = false,
  hasHistorical = false,
} = {}) {
  const historicalIntent = isHistoricalRecallRequest(query);

  if (historicalIntent && hasHistorical) {
    return {
      mode: "historical_recall",
      weights: {
        memory: hasMemories ? 0.22 : 0,
        summary: hasSummary ? 0.22 : 0,
        historical: 0.36,
        recent: 0.2,
      },
    };
  }

  return {
    mode: "balanced",
    weights: {
      memory: hasMemories ? 0.25 : 0,
      summary: hasSummary ? 0.22 : 0,
      historical: hasHistorical ? 0.2 : 0,
      recent: 0.33,
    },
  };
}

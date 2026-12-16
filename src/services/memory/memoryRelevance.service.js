import "server-only";

const RECALL_INTENT_REGEX =
  /\b(what do you (remember|know) about me|show (me )?(my )?memories|list (my )?memories|what is my name|who am i|which language do i prefer|my saved)\b/i;

export function tokenizeForMatch(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9_+#.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function isExplicitMemoryRecallQuery(query) {
  return RECALL_INTENT_REGEX.test(String(query || ""));
}

/**
 * Scores a single saved memory item deterministically against the current
 * user query and recent conversation context without extra LLM calls.
 */
export function scoreMemoryRelevance(
  memory,
  { query = "", recentContextText = "", recallIntent = false } = {}
) {
  const combinedQueryText = `${query} ${recentContextText}`.toLowerCase();
  const queryTokens = new Set(tokenizeForMatch(combinedQueryText));
  const memoryTokens = tokenizeForMatch(
    `${memory.category} ${memory.key} ${memory.value} ${memory.description}`
  );

  let overlapCount = 0;
  for (const token of memoryTokens) {
    if (queryTokens.has(token)) {
      overlapCount += 1;
    }
  }

  let score = 0;

  // Keyword overlap with active turn
  if (overlapCount > 0) {
    score += Math.min(0.45, overlapCount * 0.15);
  }

  // Category & recall weighting
  if (recallIntent) {
    score += 0.35;
  }

  if (memory.category === "identity") {
    score += 0.25;
  } else if (memory.category === "custom_instructions") {
    score += 0.3;
  } else if (memory.category === "preferences") {
    score += 0.2;
  } else if (memory.category === "projects" && /\b(project|app|stack|build|code)\b/i.test(combinedQueryText)) {
    score += 0.22;
  }

  // Explicit or manually curated facts rank above implicit automatic facts
  if (memory.source === "manual") {
    score += 0.15;
  } else if (memory.source === "explicit") {
    score += 0.12;
  }

  // Importance contribution
  const importance = typeof memory.importance === "number" ? memory.importance : 0.7;
  score += importance * 0.25;

  // Gentle recency tie-breaker (within ~30 days)
  const updatedMs = memory.updatedAt ? new Date(memory.updatedAt).getTime() : Date.now();
  const ageDays = Math.max(0, (Date.now() - updatedMs) / (1000 * 60 * 60 * 24));
  score += Math.max(0, 0.1 - Math.min(0.1, ageDays * 0.002));

  return Number(score.toFixed(4));
}

export function rankMemoriesByRelevance(memories = [], context = {}) {
  const recallIntent = isExplicitMemoryRecallQuery(context.query);

  return [...memories]
    .map((memory) => ({
      memory,
      score: scoreMemoryRelevance(memory, { ...context, recallIntent }),
    }))
    .sort((a, b) => b.score - a.score);
}

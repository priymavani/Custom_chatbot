import "server-only";

export const PROVENANCE_TYPES = {
  SAVED_MEMORY: "saved_memory",
  CURRENT_CONVERSATION: "current_conversation",
  CONVERSATION_SUMMARY: "conversation_summary",
  HISTORICAL_CONVERSATION: "historical_conversation",
  WEB_SEARCH: "web_search",
  IMAGE_SEARCH: "image_search",
};

/**
 * Builds clean, metadata-only provenance records indicating which context sources
 * were supplied to NovaChat for a turn (without leaking raw prompts or private text).
 */
export function buildContextProvenance({
  memoryCount = 0,
  recentMessageCount = 0,
  summaryUsed = false,
  historicalChunks = [],
  toolsUsed = [],
} = {}) {
  const entries = [];

  if (memoryCount > 0) {
    entries.push({
      type: PROVENANCE_TYPES.SAVED_MEMORY,
      label: `Saved memories (${memoryCount})`,
      conversationId: null,
      count: memoryCount,
    });
  }

  if (summaryUsed) {
    entries.push({
      type: PROVENANCE_TYPES.CONVERSATION_SUMMARY,
      label: "Rolling conversation summary",
      conversationId: null,
      count: 1,
    });
  }

  if (recentMessageCount > 0) {
    entries.push({
      type: PROVENANCE_TYPES.CURRENT_CONVERSATION,
      label: `Current conversation (${recentMessageCount} messages)`,
      conversationId: null,
      count: recentMessageCount,
    });
  }

  if (Array.isArray(historicalChunks) && historicalChunks.length > 0) {
    const byConv = new Map();
    for (const chunk of historicalChunks) {
      const convId = chunk.conversationId ? String(chunk.conversationId) : null;
      const title = chunk.conversationTitle || "Past conversation";
      const key = convId || title;
      const existing = byConv.get(key) || {
        type: PROVENANCE_TYPES.HISTORICAL_CONVERSATION,
        label: title,
        conversationId: convId,
        count: 0,
      };
      existing.count += 1;
      byConv.set(key, existing);
    }
    for (const item of byConv.values()) {
      entries.push(item);
    }
  }

  if (Array.isArray(toolsUsed)) {
    if (toolsUsed.includes("web_search")) {
      entries.push({
        type: PROVENANCE_TYPES.WEB_SEARCH,
        label: "Google Search snippets",
        conversationId: null,
        count: 1,
      });
    }
    if (toolsUsed.includes("image_search")) {
      entries.push({
        type: PROVENANCE_TYPES.IMAGE_SEARCH,
        label: "Google Image Search",
        conversationId: null,
        count: 1,
      });
    }
  }

  return entries;
}

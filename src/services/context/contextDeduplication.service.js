import "server-only";

function normalizeSnippetForDedup(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deduplicates candidate memories, historical chunks, and recent conversation turns
 * so the same fact or turn is not repeatedly serialized into the model context.
 */
export function deduplicateContextElements({
  memories = [],
  summaryText = "",
  historicalChunks = [],
  recentMessages = [],
  activeConversationId = null,
  coveredThroughSequence = 0,
} = {}) {
  const seenNormalized = new Set();

  for (const msg of recentMessages) {
    const norm = normalizeSnippetForDedup(msg?.content);
    if (norm && norm.length >= 24) {
      seenNormalized.add(norm);
    }
  }

  const dedupedMemories = [];
  const seenMemoryKeys = new Set();
  for (const mem of memories) {
    if (!mem) continue;
    const keyNorm = String(mem.key || "").toLowerCase();
    if (keyNorm && seenMemoryKeys.has(keyNorm)) continue;
    if (keyNorm) seenMemoryKeys.add(keyNorm);
    dedupedMemories.push(mem);
  }

  const activeConvStr = activeConversationId ? String(activeConversationId) : null;
  const dedupedChunks = [];
  const seenChunkKeys = new Set();

  for (const chunk of historicalChunks) {
    if (!chunk?.text) continue;
    const chunkConvStr = chunk.conversationId ? String(chunk.conversationId) : null;

    // Never re-inject chunks already covered by active summary or recent messages in the same chat
    if (
      activeConvStr &&
      chunkConvStr === activeConvStr &&
      typeof chunk.endSequence === "number" &&
      chunk.endSequence <= coveredThroughSequence
    ) {
      continue;
    }

    const chunkKey = `${chunkConvStr || "conv"}:${chunk.startSequence}:${chunk.endSequence}`;
    if (seenChunkKeys.has(chunkKey)) continue;

    const normText = normalizeSnippetForDedup(chunk.text);
    if (!normText || seenNormalized.has(normText)) continue;

    seenChunkKeys.add(chunkKey);
    seenNormalized.add(normText);
    dedupedChunks.push(chunk);
  }

  return {
    memories: dedupedMemories,
    summaryText: String(summaryText || "").trim(),
    historicalChunks: dedupedChunks,
    recentMessages,
  };
}

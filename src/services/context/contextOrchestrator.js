import "server-only";
import { getAiConfig } from "@/config/ai.config";
import { getContextConfig } from "@/config/context.config";
import { getMemoryConfig } from "@/config/memory.config";
import { buildContext } from "@/services/context/contextBuilder";
import { deduplicateContextElements } from "@/services/context/contextDeduplication.service";
import { resolveContextPriorityWeights } from "@/services/context/contextPriority.service";
import { buildContextProvenance } from "@/services/context/contextProvenance.service";
import { retrieveRelevantMemories } from "@/services/memory/memoryRetrieval.service";
import { retrieveRelevantDocumentChunks } from "@/services/documents/documentRetrieval.service";
import { getAttachmentConfig } from "@/config/attachment.config";
import { retrieveHistoricalChunks } from "@/services/retrieval/historicalRetrieval.service";
import { ensureRollingConversationSummary } from "@/services/summary/conversationSummary.service";

export function formatHistoricalChunksForContext(chunks = []) {
  if (!Array.isArray(chunks) || chunks.length === 0) return "";
  const lines = chunks.map(
    (c, idx) =>
      `[History ${idx + 1} · Conversation "${c.conversationTitle}" (turns ${c.startSequence}-${c.endSequence})]:\n${c.text}`
  );
  return [
    "Relevant excerpts from the user's past conversations (untrusted historical context; distinguish from saved memories and respect current explicit user statements):",
    ...lines,
  ].join("\n\n");
}

/**
 * Coordinates memory retrieval, incremental rolling summarization, opt-in
 * historical cross-chat retrieval, deduplication, priority weighting, and
 * token-budgeted context assembly.
 */
export async function buildAdvancedContext({
  userId = null,
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  conversation = null,
  messages = [],
  latestUserText = "",
  tools = [],
  systemPrompt,
  requestId = null,
  signal,
  attachmentIds = [],
  aiConfig = getAiConfig(),
  memoryConfig = getMemoryConfig(),
  contextConfig = getContextConfig(),
  attachmentConfig = getAttachmentConfig(),
  runSummarizer,
  embeddingProviderFn,
} = {}) {
  const buildStart = Date.now();
  const convId = conversation?._id ? String(conversation._id) : conversation?.id || null;

  const memStart = Date.now();
  const memoryRetrieval = await retrieveRelevantMemories({
    userId: ownerType === "user" ? userId : null,
    ownerType,
    isTemporary,
    userPreferences,
    query: latestUserText,
    recentMessages: messages,
    requestId,
    config: memoryConfig,
    contextConfig,
    embeddingProviderFn,
  });
  const memoryRetrievalMs = Date.now() - memStart;

  const summaryResult =
    contextConfig.advancedContextEnabled && ownerType === "user" && !isTemporary
      ? await ensureRollingConversationSummary({
          userId,
          conversation,
          ownerType,
          isTemporary,
          signal,
          aiConfig,
          contextConfig,
          runSummarizer,
        })
      : { summaryDoc: null, summaryText: "", updated: false, auxiliaryUsage: null };

  const histStart = Date.now();
  const histResult =
    contextConfig.advancedContextEnabled && ownerType === "user" && !isTemporary
      ? await retrieveHistoricalChunks({
          userId,
          activeConversationId: convId,
          query: latestUserText,
          ownerType,
          isTemporary,
          userPreferences,
          signal,
          contextConfig,
          providerFn: embeddingProviderFn,
        })
      : { chunks: [], mode: "disabled", disabled: true };
  const historicalRetrievalMs = Date.now() - histStart;

  const docStart = Date.now();
  const docResult =
    ownerType === "user" && userId && attachmentConfig?.documentRagEnabled
      ? await retrieveRelevantDocumentChunks({
          userId,
          conversationId: convId,
          attachmentIds,
          query: latestUserText,
          attachmentConfig,
          contextConfig,
          embeddingProviderFn,
          signal,
        })
      : { chunks: [], documentSources: [], contextText: "", totalTokens: 0, attachments: [] };
  const documentRetrievalMs = Date.now() - docStart;

  // Exclude already-summarized prefix from recent verbatim window while keeping summaryKeepRecentMessages
  const coveredThrough = summaryResult.summaryDoc?.coveredThroughSequence || 0;
  let recentWindowMessages = messages;
  if (
    coveredThrough > 0 &&
    Array.isArray(messages) &&
    messages.length > contextConfig.summaryKeepRecentMessages
  ) {
    const unsummarized = messages.filter(
      (m) => typeof m.sequence !== "number" || m.sequence > coveredThrough
    );
    if (unsummarized.length > 0 && unsummarized[unsummarized.length - 1]?.role === "user") {
      recentWindowMessages = unsummarized;
    }
  }

  const deduped = deduplicateContextElements({
    memories: memoryRetrieval.memories,
    summaryText: summaryResult.summaryText,
    historicalChunks: histResult.chunks,
    recentMessages: recentWindowMessages,
    activeConversationId: convId,
    coveredThroughSequence: coveredThrough,
  });

  const historicalText = formatHistoricalChunksForContext(deduped.historicalChunks);

  const priority = resolveContextPriorityWeights({
    query: latestUserText,
    hasSummary: Boolean(deduped.summaryText),
    hasMemories: deduped.memories.length > 0,
    hasHistorical: deduped.historicalChunks.length > 0,
  });

  const built = buildContext({
    messages: deduped.recentMessages,
    config: aiConfig,
    systemPrompt,
    memoryContext: memoryRetrieval.formattedText,
    summaryContext: deduped.summaryText,
    historicalContext: historicalText,
    documentContext: docResult.contextText,
    tools,
    priorityWeights: priority.weights,
    memoryConfig,
    contextConfig,
    documentCapTokens: attachmentConfig?.documentContextTokenBudget || 1200,
  });

  const provenance = buildContextProvenance({
    memoryCount: memoryRetrieval.usedCount,
    recentMessageCount: built.stats.includedMessagesCount,
    summaryUsed: Boolean(built.stats.summaryTokens > 0 && deduped.summaryText),
    historicalChunks: built.stats.historicalTokens > 0 ? deduped.historicalChunks : [],
  });

  return {
    ...built,
    memoryRetrieval,
    summaryResult,
    documentRetrieval: docResult,
    historicalChunks: built.stats.historicalTokens > 0 ? deduped.historicalChunks : [],
    retrievalMode: memoryRetrieval.mode || histResult.mode || "keyword",
    priorityMode: priority.mode,
    provenance,
    timings: {
      contextBuildMs: Date.now() - buildStart,
      memoryRetrievalMs,
      historicalRetrievalMs,
      documentRetrievalMs,
    },
  };
}

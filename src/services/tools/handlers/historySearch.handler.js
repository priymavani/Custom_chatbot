import "server-only";
import { getContextConfig } from "@/config/context.config";
import {
  canUseHistoricalRetrieval,
  retrieveHistoricalChunks,
} from "@/services/retrieval/historicalRetrieval.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export async function executeHistorySearchTool(args, context = {}) {
  const contextConfig = context.contextConfig || getContextConfig();
  const permission = canUseHistoricalRetrieval({
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    contextConfig,
  });

  if (!permission.allowed) {
    throw new AppError(
      ERROR_CODES.HISTORY_RETRIEVAL_DISABLED,
      "Cross-conversation history retrieval is disabled in settings or unavailable for this session.",
      { status: 403, retryable: false }
    );
  }

  const result = await retrieveHistoricalChunks({
    userId: context.userId,
    activeConversationId: context.conversationId || null,
    query: args.query,
    topK: args.limit || contextConfig.semanticRetrievalTopK,
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    signal: context.signal,
    contextConfig,
    providerFn: context.embeddingProviderFn,
    forceSearch: true,
  });

  return {
    toolName: "search_conversation_history",
    query: args.query,
    mode: result.mode,
    chunks: result.chunks.map((chunk) => ({
      conversationId: chunk.conversationId,
      conversationTitle: chunk.conversationTitle,
      messageIds: chunk.messageIds,
      startSequence: chunk.startSequence,
      endSequence: chunk.endSequence,
      excerpt: chunk.text,
      score: chunk.score,
    })),
  };
}

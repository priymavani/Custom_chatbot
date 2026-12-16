import "server-only";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import ExecutionTrace, { toPublicExecutionTrace } from "@/models/ExecutionTrace";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

/**
 * Records sanitized execution telemetry metadata for authenticated non-temporary turns.
 * Never persists raw prompts, private messages, hidden reasoning, or API keys.
 */
export async function recordExecutionTrace(
  {
    userId = null,
    ownerType = "user",
    isTemporary = false,
    conversationId = null,
    messageId = null,
    requestId,
    status = "completed",
    timings = {},
    tokens = {},
    contextBreakdown = {},
    retrieval = {},
    tools = [],
    provenance = [],
    errorCode = null,
  },
  { contextConfig = getContextConfig() } = {}
) {
  if (!contextConfig.inspectorEnabled || ownerType !== "user" || !userId || isTemporary || !requestId) {
    return null;
  }

  try {
    await connectToDatabase();
    const userObjectId = toObjectId(userId, "userId");
    const expiresAt = new Date(
      Date.now() + (contextConfig.inspectorRetentionDays || 7) * 24 * 60 * 60 * 1000
    );

    const doc = await ExecutionTrace.findOneAndUpdate(
      { userId: userObjectId, requestId: String(requestId) },
      {
        $set: {
          userId: userObjectId,
          conversationId: conversationId
            ? toObjectId(conversationId, "conversationId")
            : null,
          messageId: messageId ? toObjectId(messageId, "messageId") : null,
          requestId: String(requestId),
          isTemporary: false,
          status,
          timings: {
            totalMs: timings.totalMs ?? null,
            contextBuildMs: timings.contextBuildMs ?? null,
            memoryRetrievalMs: timings.memoryRetrievalMs ?? null,
            historicalRetrievalMs: timings.historicalRetrievalMs ?? null,
            generationMs: timings.generationMs ?? null,
            firstTokenMs: timings.firstTokenMs ?? null,
          },
          tokens: {
            estimatedInputTokens: tokens.estimatedInputTokens ?? null,
            actualInputTokens: tokens.actualInputTokens ?? null,
            actualOutputTokens: tokens.actualOutputTokens ?? null,
            actualTotalTokens: tokens.actualTotalTokens ?? null,
            auxiliaryTokens: tokens.auxiliaryTokens ?? 0,
          },
          contextBreakdown: {
            systemTokens: contextBreakdown.systemTokens ?? 0,
            memoryTokens: contextBreakdown.memoryTokens ?? 0,
            summaryTokens: contextBreakdown.summaryTokens ?? 0,
            recentHistoryTokens: contextBreakdown.recentHistoryTokens ?? 0,
            retrievedHistoryTokens: contextBreakdown.retrievedHistoryTokens ?? 0,
            toolTokens: contextBreakdown.toolTokens ?? 0,
          },
          retrieval: {
            memoryCount: retrieval.memoryCount ?? 0,
            historicalChunkCount: retrieval.historicalChunkCount ?? 0,
            summaryUsed: Boolean(retrieval.summaryUsed),
            mode: retrieval.mode || "hybrid",
            cacheHits: retrieval.cacheHits ?? 0,
          },
          tools: Array.isArray(tools)
            ? tools.map((t) => ({
                name: String(t.name || "unknown").slice(0, 64),
                durationMs: typeof t.durationMs === "number" ? t.durationMs : null,
                status: ["completed", "error", "skipped"].includes(t.status)
                  ? t.status
                  : "completed",
                cacheHit: Boolean(t.cacheHit),
              }))
            : [],
          provenance: Array.isArray(provenance) ? provenance : [],
          errorCode: errorCode ? String(errorCode).slice(0, 64) : null,
          expiresAt,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    return toPublicExecutionTrace(doc);
  } catch {
    return null;
  }
}

export async function listUserExecutionTraces(
  userId,
  { page = 1, limit = 20, contextConfig = getContextConfig() } = {}
) {
  if (!contextConfig.inspectorEnabled) {
    throw new AppError(
      ERROR_CODES.INSPECTOR_UNAVAILABLE,
      "AI Inspector is disabled on the server.",
      { status: 403, retryable: false }
    );
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [docs, total] = await Promise.all([
    ExecutionTrace.find({ userId: userObjectId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    ExecutionTrace.countDocuments({ userId: userObjectId }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    traces: docs.map(toPublicExecutionTrace),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
      hasMore: safePage < totalPages,
    },
  };
}

export async function getUserExecutionTraceByRequestId(
  userId,
  requestId,
  { contextConfig = getContextConfig() } = {}
) {
  if (!contextConfig.inspectorEnabled) {
    throw new AppError(
      ERROR_CODES.INSPECTOR_UNAVAILABLE,
      "AI Inspector is disabled on the server.",
      { status: 403, retryable: false }
    );
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const doc = await ExecutionTrace.findOne({
    userId: userObjectId,
    requestId: String(requestId || "").trim(),
  }).lean();

  if (!doc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Execution trace not found.", {
      status: 404,
      retryable: false,
    });
  }

  return toPublicExecutionTrace(doc);
}

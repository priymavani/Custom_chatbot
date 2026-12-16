import "server-only";
import { createHash } from "node:crypto";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import { estimateTextTokens } from "@/services/context/contextBudget.service";
import { isHistoricalRecallRequest } from "@/services/context/contextPriority.service";
import {
  computeEmbeddingSourceHash,
  generateEmbeddingVector,
} from "@/services/embeddings/embedding.service";
import { cosineSimilarity, isValidVector } from "@/services/embeddings/similarity.service";
import { containsSensitiveSecret } from "@/services/memory/memoryPolicy.service";
import { searchChunksWithAtlasVector } from "@/services/retrieval/vectorSearch.service";
import { extractTextFromBlocks } from "@/validations/conversation.validation";

export function canUseHistoricalRetrieval({
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  contextConfig = getContextConfig(),
} = {}) {
  const cfg = contextConfig || getContextConfig();
  if (!cfg.advancedContextEnabled || !cfg.semanticRetrievalEnabled) {
    return { allowed: false, reason: "RETRIEVAL_DISABLED" };
  }
  if (ownerType !== "user" || isTemporary) {
    return { allowed: false, reason: "UNSUPPORTED_SESSION_MODE" };
  }
  const optedIn =
    userPreferences?.crossChatHistoryEnabled !== undefined
      ? Boolean(userPreferences.crossChatHistoryEnabled)
      : Boolean(cfg.crossChatHistoryDefault);

  if (!optedIn) {
    return { allowed: false, reason: "CROSS_CHAT_HISTORY_DISABLED" };
  }

  return { allowed: true, reason: null };
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9_+#.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Indexes complete completed turns from an eligible non-temporary user
 * conversation into ContextChunks (never persisting secrets or temp chats).
 */
export async function indexConversationTurnChunks({
  userId,
  conversation,
  ownerType = "user",
  userPreferences = null,
  maxChunksPerPass = 6,
  signal,
  contextConfig = getContextConfig(),
  providerFn,
} = {}) {
  const permission = canUseHistoricalRetrieval({
    ownerType,
    isTemporary: Boolean(conversation?.isTemporary),
    userPreferences,
    contextConfig,
  });

  if (!permission.allowed || !userId || !conversation?._id) {
    return { indexedCount: 0, skipped: true };
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversation._id || conversation.id, "conversationId");
  const revision = conversation.contextRevision || 1;

  const msgs = await Message.find({
    conversationId: convObjectId,
    userId: userObjectId,
    isTemporary: { $ne: true },
    status: { $in: ["completed", "stopped"] },
  })
    .sort({ sequence: 1 })
    .select("_id role content sequence")
    .lean();

  if (msgs.length === 0) return { indexedCount: 0 };

  const existingChunks = await ContextChunk.find({
    userId: userObjectId,
    conversationId: convObjectId,
    sourceRevision: revision,
    status: "active",
  })
    .select("startSequence endSequence sourceHash")
    .lean();

  const existingRanges = new Set(
    existingChunks.map((c) => `${c.startSequence}:${c.endSequence}`)
  );

  // Pair adjacent user + assistant messages into turn chunks
  const pairs = [];
  for (let i = 0; i < msgs.length; ) {
    const cur = msgs[i];
    const next = msgs[i + 1];
    if (cur.role === "user" && next && next.role === "assistant") {
      pairs.push([cur, next]);
      i += 2;
    } else {
      pairs.push([cur]);
      i += 1;
    }
  }

  let indexedCount = 0;
  for (const turn of pairs) {
    if (indexedCount >= maxChunksPerPass) break;

    const textParts = [];
    const msgIds = [];
    for (const m of turn) {
      const txt = extractTextFromBlocks(m.content).trim();
      if (!txt || containsSensitiveSecret(txt)) continue;
      textParts.push(`${m.role === "user" ? "User" : "NovaChat"}: ${txt.slice(0, 1200)}`);
      msgIds.push(m._id);
    }

    if (textParts.length === 0) continue;
    const chunkText = textParts.join("\n").slice(0, 3000);
    const startSeq = turn[0].sequence;
    const endSeq = turn[turn.length - 1].sequence;
    if (existingRanges.has(`${startSeq}:${endSeq}`)) continue;

    const sourceHash = createHash("sha256")
      .update(`${chunkText}::rev${revision}`)
      .digest("hex");

    const embRes = await generateEmbeddingVector(chunkText, {
      signal,
      contextConfig,
      providerFn,
    });

    await ContextChunk.findOneAndUpdate(
      {
        userId: userObjectId,
        conversationId: convObjectId,
        startSequence: startSeq,
        endSequence: endSeq,
        sourceRevision: revision,
      },
      {
        $set: {
          userId: userObjectId,
          conversationId: convObjectId,
          conversationTitle: conversation.title || "Previous Chat",
          messageIds: msgIds,
          text: chunkText,
          sourceHash,
          status: "active",
          estimatedTokenCount: estimateTextTokens(chunkText),
          ...(embRes.ok
            ? {
                embedding: embRes.embedding,
                embeddingModel: embRes.model,
                embeddingDimensions: embRes.dimensions,
                embeddingStatus: "ready",
              }
            : {
                embeddingModel: contextConfig.embeddingModel,
                embeddingDimensions: contextConfig.embeddingDimensions,
                embeddingStatus: "failed",
              }),
        },
      },
      { upsert: true }
    ).catch(() => {});

    indexedCount += 1;
  }

  return { indexedCount };
}

/**
 * Retrieves bounded, relevant cross-conversation historical chunks belonging strictly
 * to the authenticated user (only when crossChatHistoryEnabled is opted in).
 */
export async function retrieveHistoricalChunks({
  userId,
  activeConversationId = null,
  query,
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  topK,
  signal,
  contextConfig = getContextConfig(),
  providerFn,
  forceSearch = false,
} = {}) {
  const permission = canUseHistoricalRetrieval({
    ownerType,
    isTemporary,
    userPreferences,
    contextConfig,
  });

  if (!permission.allowed || !userId || !String(query || "").trim()) {
    return {
      chunks: [],
      mode: permission.reason || "disabled",
      disabled: !permission.allowed,
    };
  }

  const cleanQuery = String(query || "").trim();
  // Avoid scanning unrelated history for short greetings unless forceSearch (via tool) or recall cue
  if (!forceSearch && cleanQuery.length < 10 && !isHistoricalRecallRequest(cleanQuery)) {
    return { chunks: [], mode: "skipped_short_query", disabled: false };
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");

  const validConvs = await Conversation.find({
    userId: userObjectId,
    ownerType: "user",
    isTemporary: { $ne: true },
  })
    .select("_id title contextRevision")
    .lean();

  const validConvMap = new Map(
    validConvs.map((c) => [String(c._id), c])
  );

  if (validConvMap.size === 0) {
    return { chunks: [], mode: "empty", disabled: false };
  }

  const queryEmbeddingRes =
    contextConfig.embeddingsEnabled && contextConfig.semanticRetrievalMode !== "keyword"
      ? await generateEmbeddingVector(cleanQuery, {
          signal,
          contextConfig,
          providerFn,
        })
      : { ok: false, embedding: null };

  const queryVector = queryEmbeddingRes.ok ? queryEmbeddingRes.embedding : null;
  const queryTokens = new Set(tokenize(cleanQuery));
  const limitK = topK || contextConfig.semanticRetrievalTopK || 5;
  const threshold = contextConfig.semanticSimilarityThreshold ?? 0.5;

  let candidates = [];
  let usedAtlas = false;

  if (queryVector && contextConfig.atlasVectorSearchEnabled) {
    const atlasRes = await searchChunksWithAtlasVector({
      userId,
      queryVector,
      limit: limitK * 3,
      contextConfig,
    });
    if (atlasRes.supported && atlasRes.results.length > 0) {
      candidates = atlasRes.results;
      usedAtlas = true;
    }
  }

  if (candidates.length === 0) {
    const filter = {
      userId: userObjectId,
      status: "active",
    };
    if (activeConversationId) {
      filter.conversationId = { $ne: toObjectId(activeConversationId, "conversationId") };
    }

    candidates = await ContextChunk.find(filter)
      .sort({ updatedAt: -1 })
      .limit(contextConfig.historicalCandidateLimit || 100)
      .lean();
  }

  const activeConvStr = activeConversationId ? String(activeConversationId) : null;
  const scored = [];

  for (const chunk of candidates) {
    const convIdStr = String(chunk.conversationId);
    if (activeConvStr && convIdStr === activeConvStr) continue;

    const convMeta = validConvMap.get(convIdStr);
    if (!convMeta) continue;
    // Reject stale chunks generated before edits/regeneration incremented contextRevision
    if ((chunk.sourceRevision || 1) !== (convMeta.contextRevision || 1)) continue;

    const chunkTokens = tokenize(chunk.text);
    let overlap = 0;
    for (const t of chunkTokens) {
      if (queryTokens.has(t)) overlap += 1;
    }
    const keywordScore = overlap > 0 ? Math.min(0.6, overlap * 0.15) : 0;

    let semanticScore = 0;
    const vecCompatible =
      queryVector &&
      chunk.embeddingStatus === "ready" &&
      chunk.embeddingModel === contextConfig.embeddingModel &&
      chunk.embeddingDimensions === contextConfig.embeddingDimensions &&
      isValidVector(chunk.embedding, contextConfig.embeddingDimensions);

    if (vecCompatible) {
      semanticScore = Math.max(0, cosineSimilarity(queryVector, chunk.embedding));
    }

    if (vecCompatible && semanticScore < threshold && keywordScore === 0 && !forceSearch) {
      continue;
    }
    if (!vecCompatible && keywordScore === 0 && !forceSearch) {
      continue;
    }

    const totalScore = vecCompatible
      ? semanticScore * 0.7 + keywordScore * 0.45
      : keywordScore;

    if (totalScore <= 0 && !forceSearch) continue;

    scored.push({
      chunkId: String(chunk._id),
      conversationId: convIdStr,
      conversationTitle: chunk.conversationTitle || convMeta.title || "Past conversation",
      messageIds: Array.isArray(chunk.messageIds) ? chunk.messageIds.map(String) : [],
      startSequence: chunk.startSequence,
      endSequence: chunk.endSequence,
      text: chunk.text,
      estimatedTokens: chunk.estimatedTokenCount || estimateTextTokens(chunk.text),
      score: Number(totalScore.toFixed(4)),
      semanticScore,
      keywordScore,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const selected = [];
  let tokensUsed = 0;
  const budgetCap = contextConfig.historicalContextTokenBudget || 800;

  for (const item of scored) {
    if (selected.length >= limitK) break;
    if (tokensUsed + item.estimatedTokens > budgetCap && selected.length > 0) {
      continue;
    }
    selected.push(item);
    tokensUsed += item.estimatedTokens;
  }

  return {
    chunks: selected,
    mode: usedAtlas
      ? "atlas_vector"
      : queryVector
        ? contextConfig.semanticRetrievalMode
        : "keyword_fallback",
    disabled: false,
    sourceHashChecked: Boolean(computeEmbeddingSourceHash),
  };
}

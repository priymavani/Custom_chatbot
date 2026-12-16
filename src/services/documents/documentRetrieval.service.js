import "server-only";
import { getAttachmentConfig } from "@/config/attachment.config";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Attachment from "@/models/Attachment";
import DocumentChunk from "@/models/DocumentChunk";
import { estimateTextTokens as estimateTokenCount } from "@/services/context/contextBudget.service";
import { embedTextWithLocalModel } from "@/services/embeddings/localEmbedding.provider";
import { cosineSimilarity, isValidVector } from "@/services/embeddings/similarity.service";
import { tokenizeForMatch } from "@/services/memory/memoryRelevance.service";

function computeLexicalMatchScore(queryTokens, text) {
  if (!queryTokens || queryTokens.size === 0 || !text) return 0;
  const targetTokens = new Set(tokenizeForMatch(text));
  if (targetTokens.size === 0) return 0;

  let hits = 0;
  for (const token of queryTokens) {
    if (targetTokens.has(token)) hits += 1;
  }
  return hits / Math.max(1, Math.min(queryTokens.size, 8));
}

export async function getEligibleReadyAttachments({
  userId,
  conversationId = null,
  attachmentIds = [],
} = {}) {
  if (!userId) return [];
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");

  const validExplicitIds = (Array.isArray(attachmentIds) ? attachmentIds : [])
    .filter((id) => isValidObjectId(id))
    .map((id) => toObjectId(id, "attachmentId"));

  const orConditions = [];
  if (validExplicitIds.length > 0) {
    orConditions.push({ _id: { $in: validExplicitIds } });
  }
  if (conversationId && isValidObjectId(conversationId)) {
    orConditions.push({ conversationId: toObjectId(conversationId, "conversationId") });
  }

  if (orConditions.length === 0) return [];

  return Attachment.find({
    userId: userObjectId,
    status: "ready",
    $or: orConditions,
  })
    .sort({ createdAt: 1 })
    .lean();
}

export async function retrieveRelevantDocumentChunks({
  userId,
  conversationId = null,
  attachmentIds = [],
  query = "",
  limit = null,
  tokenBudget = null,
  attachmentConfig = getAttachmentConfig(),
  contextConfig = getContextConfig(),
  embeddingProviderFn = embedTextWithLocalModel,
  signal,
} = {}) {
  if (!attachmentConfig.documentRagEnabled || !userId) {
    return {
      chunks: [],
      documentSources: [],
      contextText: "",
      totalTokens: 0,
      attachments: [],
    };
  }

  const eligibleAttachments = await getEligibleReadyAttachments({
    userId,
    conversationId,
    attachmentIds,
  });

  if (eligibleAttachments.length === 0) {
    return {
      chunks: [],
      documentSources: [],
      contextText: "",
      totalTokens: 0,
      attachments: [],
    };
  }

  const userObjectId = toObjectId(userId, "userId");
  const eligibleIds = eligibleAttachments.map((a) => a._id);
  const attById = new Map(eligibleAttachments.map((a) => [String(a._id), a]));

  const maxChunksLimit = Math.max(150, attachmentConfig.documentMaxChunks * eligibleIds.length);
  const candidateChunks = await DocumentChunk.find({
    userId: userObjectId,
    attachmentId: { $in: eligibleIds },
  })
    .select("+embedding")
    .sort({ attachmentId: 1, chunkIndex: 1 })
    .limit(Math.min(600, maxChunksLimit))
    .lean();

  if (candidateChunks.length === 0) {
    return {
      chunks: [],
      documentSources: [],
      contextText: "",
      totalTokens: 0,
      attachments: eligibleAttachments,
    };
  }

  let queryEmbedding = null;
  if (query && contextConfig.embeddingsEnabled) {
    try {
      queryEmbedding = await embeddingProviderFn(
        String(query).slice(0, contextConfig.embeddingMaxTextLength || 4000),
        {
          model: contextConfig.embeddingModel,
          expectedDimensions: contextConfig.embeddingDimensions,
          timeoutMs: contextConfig.embeddingTimeoutMs,
          signal,
        }
      );
    } catch {
      queryEmbedding = null;
    }
  }

  const hasQueryVector = isValidVector(queryEmbedding, contextConfig.embeddingDimensions);
  const queryTokens = new Set(tokenizeForMatch(query));
  const topK = limit || attachmentConfig.documentRetrievalTopK || 5;
  const maxTokens = tokenBudget || attachmentConfig.documentContextTokenBudget || 1200;

  const isWholeDocQuery =
    /\b(summar|overview|what is this (file|doc|document|pdf)|about this (file|doc|document|pdf)|explain all|full document)\b/i.test(
      query
    );

  const scored = candidateChunks.map((chunk) => {
    const lexicalScore = computeLexicalMatchScore(queryTokens, chunk.text);
    const hasChunkVec =
      chunk.embeddingStatus === "ready" &&
      isValidVector(chunk.embedding, contextConfig.embeddingDimensions);

    const semanticScore =
      hasQueryVector && hasChunkVec
        ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
        : 0;

    // Slight boost for chunkIndex === 0 (document overview / CSV verified summary) on broad queries
    const leadBoost = isWholeDocQuery && chunk.chunkIndex === 0 ? 0.35 : 0;
    const score = hasQueryVector && hasChunkVec
      ? lexicalScore * 0.45 + semanticScore * 0.55 + leadBoost
      : lexicalScore + leadBoost + (chunk.chunkIndex === 0 ? 0.05 : 0);

    return {
      chunk,
      score,
      lexicalScore,
      semanticScore,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.chunk.chunkIndex || 0) - (b.chunk.chunkIndex || 0);
  });

  const selected = [];
  const selectedTexts = [];
  let usedTokens = 0;

  for (const item of scored) {
    if (selected.length >= topK) break;
    const att = attById.get(String(item.chunk.attachmentId));
    if (!att) continue;

    // Preserve CSV deterministic summary chunk when CSV is small/relevant
    const chunkText = item.chunk.text.trim();
    if (!chunkText) continue;

    const est = item.chunk.estimatedTokenCount || estimateTokenCount(chunkText);
    if (selected.length > 0 && usedTokens + est > maxTokens) {
      continue;
    }

    const sourceId = `D${selected.length + 1}`;
    selected.push({
      id: sourceId,
      attachmentId: String(att._id),
      fileName: att.originalName,
      extension: att.extension,
      chunkIndex: item.chunk.chunkIndex,
      pageStart: item.chunk.pageStart ?? null,
      pageEnd: item.chunk.pageEnd ?? null,
      sectionTitle: item.chunk.sectionTitle || null,
      lineStart: item.chunk.lineStart ?? null,
      lineEnd: item.chunk.lineEnd ?? null,
      isTruncated: Boolean(att.isTruncated),
      warnings: Array.isArray(att.warnings) ? att.warnings : [],
      text: chunkText,
      score: Number(item.score.toFixed(4)),
    });
    selectedTexts.push(chunkText);
    usedTokens += est + 16;
  }

  const documentSources = selected.map((s) => ({
    id: s.id,
    attachmentId: s.attachmentId,
    fileName: s.fileName,
    extension: s.extension,
    pageStart: s.pageStart,
    pageEnd: s.pageEnd,
    sectionTitle: s.sectionTitle,
    lineStart: s.lineStart,
    lineEnd: s.lineEnd,
    isTruncated: s.isTruncated,
  }));

  const truncationNotes = eligibleAttachments
    .filter((a) => a.isTruncated && Array.isArray(a.warnings) && a.warnings.length > 0)
    .map((a) => `Notice for ${a.originalName}: ${a.warnings.join(" ")}`);

  const formattedSections = selected.map((s) => {
    const locParts = [];
    if (s.pageStart) {
      locParts.push(
        s.pageEnd && s.pageEnd !== s.pageStart
          ? `pages ${s.pageStart}-${s.pageEnd}`
          : `page ${s.pageStart}`
      );
    }
    if (s.lineStart) {
      locParts.push(
        s.lineEnd && s.lineEnd !== s.lineStart
          ? `lines ${s.lineStart}-${s.lineEnd}`
          : `line ${s.lineStart}`
      );
    }
    if (s.sectionTitle) {
      locParts.push(s.sectionTitle);
    }
    const locStr = locParts.length > 0 ? ` (${locParts.join(", ")})` : "";
    return `[${s.id}] ${s.fileName}${locStr}\n${s.text}`;
  });

  if (truncationNotes.length > 0) {
    formattedSections.push(truncationNotes.join("\n"));
  }

  return {
    chunks: selected,
    documentSources,
    contextText: formattedSections.join("\n\n---\n\n"),
    totalTokens: estimateTokenCount(formattedSections.join("\n\n---\n\n")),
    attachments: eligibleAttachments,
  };
}

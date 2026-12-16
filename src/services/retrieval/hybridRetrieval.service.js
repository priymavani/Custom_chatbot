import "server-only";
import { getContextConfig } from "@/config/context.config";
import { cosineSimilarity, isValidVector } from "@/services/embeddings/similarity.service";
import {
  isExplicitMemoryRecallQuery,
  scoreMemoryRelevance,
} from "@/services/memory/memoryRelevance.service";

function isCompatibleMemoryEmbedding(memory, contextConfig) {
  return (
    memory?.embeddingStatus === "ready" &&
    memory?.embeddingModel === contextConfig.embeddingModel &&
    memory?.embeddingDimensions === contextConfig.embeddingDimensions &&
    isValidVector(memory?.embedding, contextConfig.embeddingDimensions)
  );
}

/**
 * Combines normalized deterministic keyword/category/source scoring with
 * compatible cosine semantic similarity. Supports hybrid, semantic, and
 * keyword fallback modes without elevating semantic scores above explicit authority.
 */
export function rankMemoriesHybrid({
  memories = [],
  query = "",
  recentContextText = "",
  queryEmbedding = null,
  contextConfig = getContextConfig(),
} = {}) {
  const recallIntent = isExplicitMemoryRecallQuery(query);
  const threshold = contextConfig.semanticSimilarityThreshold ?? 0.5;
  const requestedMode = contextConfig.semanticRetrievalMode || "hybrid";
  const hasQueryVector =
    contextConfig.semanticRetrievalEnabled &&
    isValidVector(queryEmbedding, contextConfig.embeddingDimensions);

  const effectiveMode =
    requestedMode === "keyword" || !hasQueryVector ? "keyword" : requestedMode;

  const scored = memories.map((memory) => {
    const keywordScore = scoreMemoryRelevance(memory, {
      query,
      recentContextText,
      recallIntent,
    });

    let semanticScore = 0;
    let usedSemantic = false;
    if (hasQueryVector && isCompatibleMemoryEmbedding(memory, contextConfig)) {
      semanticScore = Math.max(0, cosineSimilarity(queryEmbedding, memory.embedding));
      usedSemantic = true;
    }

    let finalScore;
    if (effectiveMode === "semantic" && usedSemantic) {
      // Even in semantic mode, explicit/identity recall retains slight authority tie-break
      finalScore = semanticScore + (recallIntent ? 0.15 : 0) + (memory.source === "manual" ? 0.05 : 0);
    } else if (effectiveMode === "hybrid" && usedSemantic) {
      const semanticBoost = semanticScore >= threshold ? semanticScore * 0.65 : semanticScore * 0.25;
      finalScore = keywordScore + semanticBoost;
    } else {
      finalScore = keywordScore;
    }

    return {
      memory,
      score: Number(finalScore.toFixed(4)),
      keywordScore,
      semanticScore,
      usedSemantic,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  return {
    mode: hasQueryVector ? effectiveMode : "keyword_fallback",
    items: scored,
  };
}

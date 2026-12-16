import "server-only";
import { createHash } from "node:crypto";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase } from "@/lib/mongodb";
import Memory from "@/models/Memory";
import { embedTextWithLocalModel } from "@/services/embeddings/localEmbedding.provider";
import { isValidVector, normalizeVector } from "@/services/embeddings/similarity.service";
import { ERROR_CODES } from "@/utils/errorHandler";

const MAX_CONCURRENT_EMBEDDINGS = 2;
let activeEmbeddingsCount = 0;
const embeddingWaitQueue = [];

async function withConcurrencyLimit(fn) {
  if (activeEmbeddingsCount >= MAX_CONCURRENT_EMBEDDINGS) {
    await new Promise((resolve) => embeddingWaitQueue.push(resolve));
  }
  activeEmbeddingsCount += 1;
  try {
    return await fn();
  } finally {
    activeEmbeddingsCount -= 1;
    const next = embeddingWaitQueue.shift();
    if (next) next();
  }
}

export function computeEmbeddingSourceHash(text, modelName) {
  const normalized = String(text || "").replace(/\s+/g, " ").trim();
  return createHash("sha256")
    .update(`${String(modelName || "")}::${normalized}`)
    .digest("hex");
}

/**
 * Safely generates a normalized embedding vector within bounded length and concurrency.
 * Never throws; returns structured availability status so callers can fall back cleanly.
 */
export async function generateEmbeddingVector(
  text,
  { signal, contextConfig = getContextConfig(), providerFn = embedTextWithLocalModel } = {}
) {
  if (!contextConfig.embeddingsEnabled) {
    return {
      ok: false,
      embedding: null,
      errorCode: ERROR_CODES.EMBEDDING_MODEL_UNAVAILABLE,
    };
  }

  const bounded = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, contextConfig.embeddingMaxTextLength || 4000);

  if (!bounded) {
    return {
      ok: false,
      embedding: null,
      errorCode: ERROR_CODES.EMBEDDING_GENERATION_FAILED,
    };
  }

  try {
    const rawVector = await withConcurrencyLimit(() =>
      providerFn(bounded, {
        model: contextConfig.embeddingModel,
        expectedDimensions: contextConfig.embeddingDimensions,
        timeoutMs: contextConfig.embeddingTimeoutMs,
        signal,
      })
    );

    const normalized = normalizeVector(rawVector);
    if (!isValidVector(normalized, contextConfig.embeddingDimensions)) {
      return {
        ok: false,
        embedding: null,
        errorCode: ERROR_CODES.EMBEDDING_DIMENSION_MISMATCH,
      };
    }

    return {
      ok: true,
      embedding: normalized,
      model: contextConfig.embeddingModel,
      dimensions: contextConfig.embeddingDimensions,
    };
  } catch (error) {
    return {
      ok: false,
      embedding: null,
      errorCode: error?.code || ERROR_CODES.EMBEDDING_GENERATION_FAILED,
    };
  }
}

export function buildMemoryEmbeddingText(memory) {
  return `${memory.category || "other"} ${memory.key || ""}: ${
    memory.description || memory.value || ""
  }`.trim();
}

/**
 * Generates and stores a Memory document's embedding vector only when missing,
 * stale, or matching a different model/content hash. Never fails the memory CRUD write.
 */
export async function ensureMemoryEmbedding(
  memoryDocOrObj,
  { contextConfig = getContextConfig(), providerFn, signal } = {}
) {
  if (!memoryDocOrObj || !contextConfig.embeddingsEnabled) return null;

  const text = buildMemoryEmbeddingText(memoryDocOrObj);
  const sourceHash = computeEmbeddingSourceHash(text, contextConfig.embeddingModel);

  const alreadyValid =
    memoryDocOrObj.embeddingStatus === "ready" &&
    memoryDocOrObj.embeddingSourceHash === sourceHash &&
    memoryDocOrObj.embeddingModel === contextConfig.embeddingModel &&
    memoryDocOrObj.embeddingDimensions === contextConfig.embeddingDimensions;

  if (alreadyValid) {
    return { skipped: true, sourceHash };
  }

  const gen = await generateEmbeddingVector(text, {
    signal,
    contextConfig,
    providerFn,
  });

  await connectToDatabase();
  const memoryId = memoryDocOrObj._id || memoryDocOrObj.id;

  if (gen.ok && gen.embedding) {
    await Memory.updateOne(
      { _id: memoryId },
      {
        $set: {
          embedding: gen.embedding,
          embeddingModel: gen.model,
          embeddingDimensions: gen.dimensions,
          embeddingStatus: "ready",
          embeddingUpdatedAt: new Date(),
          embeddingSourceHash: sourceHash,
        },
      }
    ).catch(() => {});

    return { ok: true, embedding: gen.embedding, sourceHash };
  }

  await Memory.updateOne(
    { _id: memoryId },
    {
      $set: {
        embeddingStatus: "failed",
      },
    }
  ).catch(() => {});

  return { ok: false, errorCode: gen.errorCode };
}

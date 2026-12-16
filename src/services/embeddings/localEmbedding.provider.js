import "server-only";
import path from "node:path";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";

const pipelinePromises = new Map();

/**
 * Lazily initializes and caches the Transformers.js feature-extraction pipeline
 * on the Node.js server runtime. Never executed during static Next.js build steps.
 */
export async function getLocalEmbeddingPipeline(
  modelName = "Xenova/all-MiniLM-L6-v2",
  { dtype = process.env.EMBEDDING_DTYPE || "q8" } = {}
) {
  // Never attempt downloading HuggingFace model weights during ordinary automated unit tests
  // unless explicitly opted in for a local embedding smoke test.
  if (
    (process.env.VITEST === "true" || process.env.NODE_ENV === "test") &&
    process.env.EMBEDDINGS_ALLOW_DOWNLOAD_IN_TEST !== "true"
  ) {
    throw new AppError(
      ERROR_CODES.EMBEDDING_MODEL_UNAVAILABLE,
      "Local embedding model download is disabled in automated test mode.",
      { status: 503, retryable: false }
    );
  }

  const normalizedDtype = String(dtype || "q8").trim() || "q8";
  const key = `${String(modelName || "Xenova/all-MiniLM-L6-v2").trim()}::${normalizedDtype}`;
  if (pipelinePromises.has(key)) {
    return pipelinePromises.get(key);
  }

  const initPromise = (async () => {
    try {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.allowLocalModels = true;
      env.cacheDir = path.join(process.cwd(), ".cache", "transformers");

      return await pipeline("feature-extraction", String(modelName || "Xenova/all-MiniLM-L6-v2").trim(), {
        dtype: normalizedDtype,
      });
    } catch (error) {
      pipelinePromises.delete(key);
      throw new AppError(
        ERROR_CODES.EMBEDDING_MODEL_UNAVAILABLE,
        "Local embedding model could not be initialized.",
        { status: 503, retryable: false, cause: error }
      );
    }
  })();

  pipelinePromises.set(key, initPromise);
  return initPromise;
}

export async function embedTextWithLocalModel(
  text,
  {
    model = "Xenova/all-MiniLM-L6-v2",
    expectedDimensions = 384,
    timeoutMs = 15000,
    signal,
    pipelineLoader = getLocalEmbeddingPipeline,
  } = {}
) {
  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Embedding cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  let timer = null;
  let timedOut = false;

  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(
        new AppError(
          ERROR_CODES.EMBEDDING_GENERATION_FAILED,
          "Local embedding generation timed out.",
          { status: 504, retryable: true }
        )
      );
    }, timeoutMs);
  });

  const abortPromise = signal
    ? new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () =>
            reject(
              new AppError(ERROR_CODES.REQUEST_ABORTED, "Embedding cancelled.", {
                status: 499,
                retryable: false,
              })
            ),
          { once: true }
        );
      })
    : null;

  const work = (async () => {
    const extractor = await pipelineLoader(model);
    const output = await extractor(text, {
      pooling: "mean",
      normalize: true,
    });

    const vector = output?.data ? Array.from(output.data) : [];
    if (
      typeof expectedDimensions === "number" &&
      expectedDimensions > 0 &&
      vector.length !== expectedDimensions
    ) {
      throw new AppError(
        ERROR_CODES.EMBEDDING_DIMENSION_MISMATCH,
        `Expected ${expectedDimensions}-dimension embedding but received ${vector.length}.`,
        { status: 500, retryable: false }
      );
    }

    if (vector.length === 0 || !vector.every(Number.isFinite)) {
      throw new AppError(
        ERROR_CODES.EMBEDDING_GENERATION_FAILED,
        "Local embedding model returned invalid or non-finite vector values.",
        { status: 500, retryable: false }
      );
    }

    return vector;
  })();

  try {
    const racers = [work, timeoutPromise];
    if (abortPromise) racers.push(abortPromise);
    return await Promise.race(racers);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (timedOut) {
      throw new AppError(
        ERROR_CODES.EMBEDDING_GENERATION_FAILED,
        "Local embedding generation timed out.",
        { status: 504, retryable: true }
      );
    }
    if (signal?.aborted || isAbortError(error)) {
      throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Embedding cancelled.", {
        status: 499,
        retryable: false,
      });
    }
    throw new AppError(
      ERROR_CODES.EMBEDDING_GENERATION_FAILED,
      "Failed to generate local embedding vector.",
      { status: 500, retryable: false, cause: error }
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function clearEmbeddingPipelineCacheForTest() {
  pipelinePromises.clear();
}

#!/usr/bin/env node
/**
 * Pre-downloads and verifies the local HuggingFace embedding model
 * into `.cache/transformers` outside normal chat request execution.
 */
import path from "node:path";

async function main() {
  const modelName = process.env.EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2";
  const dtype = process.env.EMBEDDING_DTYPE || "q8";
  const expectedDims = Number.parseInt(process.env.EMBEDDING_DIMENSIONS || "384", 10);

  console.log(`Preparing local embedding model: ${modelName} (dtype=${dtype})...`);
  const { pipeline, env } = await import("@huggingface/transformers");
  env.allowLocalModels = true;
  env.cacheDir = path.join(process.cwd(), ".cache", "transformers");

  const extractor = await pipeline("feature-extraction", modelName, { dtype });
  const a = Array.from(
    (await extractor("NovaChat backend document intelligence", { pooling: "mean", normalize: true })).data
  );
  const b = Array.from(
    (await extractor("Server-side RAG document retrieval architecture", { pooling: "mean", normalize: true })).data
  );
  const c = Array.from(
    (await extractor("Strawberry ice cream dessert recipe", { pooling: "mean", normalize: true })).data
  );

  const dot = (x, y) => x.reduce((sum, val, i) => sum + val * y[i], 0);
  const simRelated = Number(dot(a, b).toFixed(4));
  const simUnrelated = Number(dot(a, c).toFixed(4));

  if (a.length !== expectedDims || !a.every(Number.isFinite)) {
    throw new Error(`Unexpected embedding shape (${a.length}) or non-finite values.`);
  }

  console.log("Embedding model ready:", {
    modelName,
    dtype,
    dimensions: a.length,
    normalized: true,
    simRelated,
    simUnrelated,
  });
}

main().catch((err) => {
  console.error("Embedding model setup failed:", err.message);
  process.exit(1);
});

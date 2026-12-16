import "server-only";

export function isValidVector(vec, expectedDimensions = null) {
  if (!Array.isArray(vec) || vec.length === 0) return false;
  if (
    typeof expectedDimensions === "number" &&
    expectedDimensions > 0 &&
    vec.length !== expectedDimensions
  ) {
    return false;
  }
  for (let i = 0; i < vec.length; i += 1) {
    if (typeof vec[i] !== "number" || !Number.isFinite(vec[i])) {
      return false;
    }
  }
  return true;
}

export function normalizeVector(vec) {
  if (!isValidVector(vec)) return null;
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  if (sumSq <= 0 || !Number.isFinite(sumSq)) {
    return null;
  }
  const norm = Math.sqrt(sumSq);
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    out[i] = vec[i] / norm;
  }
  return out;
}

/**
 * Computes deterministic cosine similarity for two numeric vectors.
 * Returns 0 safely on dimension mismatch, invalid values, or zero-norm vectors.
 */
export function cosineSimilarity(vecA, vecB) {
  if (!isValidVector(vecA) || !isValidVector(vecB)) return 0;
  if (vecA.length !== vecB.length) return 0;

  let dot = 0;
  let normASq = 0;
  let normBSq = 0;

  for (let i = 0; i < vecA.length; i += 1) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normASq += a * a;
    normBSq += b * b;
  }

  if (normASq <= 0 || normBSq <= 0) return 0;
  const denom = Math.sqrt(normASq) * Math.sqrt(normBSq);
  if (!Number.isFinite(denom) || denom <= 0) return 0;

  const raw = dot / denom;
  return Math.max(-1, Math.min(1, Number(raw.toFixed(6))));
}

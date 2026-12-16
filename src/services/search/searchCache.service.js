import "server-only";
import { createHash } from "node:crypto";
import { connectToDatabase } from "@/lib/mongodb";
import SearchCache from "@/models/SearchCache";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const inFlightSearches = new Map();

export function normalizeSearchQuery(query) {
  return String(query || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function buildSearchCacheKey({ engine, query, hl = "en", gl = "in", limit = 5 }) {
  const canonical = JSON.stringify({
    engine: String(engine || "google"),
    q: normalizeSearchQuery(query),
    hl: String(hl || "en").toLowerCase(),
    gl: String(gl || "in").toLowerCase(),
    limit: Number(limit) || 5,
  });

  return createHash("sha256").update(canonical).digest("hex");
}

export async function getCachedSearchResult({ engine, query, hl, gl, limit }) {
  const cacheKey = buildSearchCacheKey({ engine, query, hl, gl, limit });
  await connectToDatabase();
  const now = new Date();

  const doc = await SearchCache.findOne({
    cacheKey,
    expiresAt: { $gt: now },
  }).lean();

  if (!doc) {
    return null;
  }

  // Increment hitCount best-effort without delaying the response
  SearchCache.updateOne(
    { _id: doc._id },
    { $inc: { hitCount: 1 } }
  ).catch(() => {});

  return {
    cacheKey,
    data: doc.results,
    cachedAt: doc.createdAt || null,
    expiresAt: doc.expiresAt,
  };
}

export async function setCachedSearchResult({
  engine,
  query,
  hl,
  gl,
  limit,
  results,
  ttlMinutes,
}) {
  if (!results || typeof results !== "object") {
    return null;
  }

  const cacheKey = buildSearchCacheKey({ engine, query, hl, gl, limit });
  await connectToDatabase();

  const ttlMs = Math.max(1, Number(ttlMinutes) || 60) * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);

  return SearchCache.findOneAndUpdate(
    { cacheKey },
    {
      $set: {
        cacheKey,
        engine,
        query: String(query || "").trim().slice(0, 400),
        parameters: { hl, gl, limit },
        results,
        expiresAt,
      },
      $setOnInsert: {
        hitCount: 0,
      },
    },
    { upsert: true, returnDocument: "after" }
  );
}

/**
 * Deduplicates identical concurrent external search calls so rapid parallel
 * requests for the same query only invoke SerpAPI once.
 */
export async function dedupeInFlightSearch(cacheKey, loaderFn, signal) {
  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Search request was cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  let sharedPromise = inFlightSearches.get(cacheKey);
  if (!sharedPromise) {
    sharedPromise = Promise.resolve()
      .then(() => loaderFn())
      .finally(() => {
        if (inFlightSearches.get(cacheKey) === sharedPromise) {
          inFlightSearches.delete(cacheKey);
        }
      });
    inFlightSearches.set(cacheKey, sharedPromise);
  }

  if (!signal) {
    return sharedPromise;
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(
        new AppError(ERROR_CODES.REQUEST_ABORTED, "Search request was cancelled.", {
          status: 499,
          retryable: false,
        })
      );
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener("abort", onAbort, { once: true });

    sharedPromise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

export function clearInFlightSearchesForTest() {
  inFlightSearches.clear();
}

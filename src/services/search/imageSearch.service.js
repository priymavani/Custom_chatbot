import "server-only";
import { getSearchConfig } from "@/config/search.config";
import {
  buildSearchCacheKey,
  dedupeInFlightSearch,
  getCachedSearchResult,
  setCachedSearchResult,
} from "@/services/search/searchCache.service";
import {
  recordSearchCacheHit,
  recordSearchOutcome,
  reserveSearchQuota,
} from "@/services/search/searchQuota.service";
import {
  executeSerpApiRequest,
  extractDomainFromUrl,
  sanitizeHttpUrl,
} from "@/services/search/serpapi.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

function truncateTitle(text, maxLen = 160) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

export function normalizeImageSearchResponse(rawPayload, { query, maxResults = 6 } = {}) {
  const seenImages = new Set();
  const normalizedImages = [];

  const items = Array.isArray(rawPayload?.images_results)
    ? rawPayload.images_results
    : [];

  for (const item of items) {
    if (normalizedImages.length >= maxResults) break;

    const imageUrl = sanitizeHttpUrl(item?.original || item?.image);
    const thumbnailUrl = sanitizeHttpUrl(item?.thumbnail);
    const sourceUrl = sanitizeHttpUrl(item?.link);

    const primaryUrl = imageUrl || thumbnailUrl;
    if (!primaryUrl) continue;

    const dedupKey = primaryUrl.toLowerCase();
    if (seenImages.has(dedupKey)) continue;
    seenImages.add(dedupKey);

    const fallbackSourceName = sourceUrl ? extractDomainFromUrl(sourceUrl) : "";
    const width =
      Number.isFinite(Number(item?.original_width)) && Number(item.original_width) > 0
        ? Number(item.original_width)
        : null;
    const height =
      Number.isFinite(Number(item?.original_height)) && Number(item.original_height) > 0
        ? Number(item.original_height)
        : null;

    normalizedImages.push({
      id: `image_${normalizedImages.length + 1}`,
      title: truncateTitle(item?.title || fallbackSourceName || query || "Image", 160),
      thumbnailUrl: thumbnailUrl || imageUrl,
      imageUrl: imageUrl || thumbnailUrl,
      sourceUrl: sourceUrl || null,
      sourceName: truncateTitle(item?.source || fallbackSourceName || "", 100) || null,
      width,
      height,
    });
  }

  return {
    query: String(query || "").trim(),
    images: normalizedImages,
    retrievedAt: new Date().toISOString(),
  };
}

export async function performImageSearch({
  query,
  hl,
  gl,
  userId = null,
  signal,
  bypassCache = false,
  config = getSearchConfig(),
  fetchImpl,
}) {
  if (!config.imageSearchEnabled) {
    throw new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "Image search is currently disabled or unconfigured.",
      { status: 503, retryable: false }
    );
  }

  const cleanQuery = String(query || "").trim();
  const effectiveHl = hl || config.defaultHl || "en";
  const effectiveGl = gl || config.defaultGl || "in";
  const limit = config.maxImageResults || 6;

  if (!bypassCache) {
    const cached = await getCachedSearchResult({
      engine: "google_images",
      query: cleanQuery,
      hl: effectiveHl,
      gl: effectiveGl,
      limit,
    }).catch(() => null);

    if (cached?.data) {
      await recordSearchCacheHit({ userId }).catch(() => {});
      return {
        ...cached.data,
        fromCache: true,
        cachedAt: cached.cachedAt,
      };
    }
  }

  const cacheKey = buildSearchCacheKey({
    engine: "google_images",
    query: cleanQuery,
    hl: effectiveHl,
    gl: effectiveGl,
    limit,
  });

  return dedupeInFlightSearch(
    cacheKey,
    async () => {
      await reserveSearchQuota({ userId, searchType: "images", config });

      try {
        const raw = await executeSerpApiRequest({
          engine: "google_images",
          query: cleanQuery,
          hl: effectiveHl,
          gl: effectiveGl,
          timeoutMs: config.serpTimeoutMs,
          signal,
          config,
          fetchImpl,
        });

        const normalized = normalizeImageSearchResponse(raw, {
          query: cleanQuery,
          maxResults: limit,
        });

        await setCachedSearchResult({
          engine: "google_images",
          query: cleanQuery,
          hl: effectiveHl,
          gl: effectiveGl,
          limit,
          results: normalized,
          ttlMinutes: config.imageCacheTtlMinutes,
        }).catch(() => {});

        await recordSearchOutcome({ userId, success: true, config }).catch(() => {});

        return {
          ...normalized,
          fromCache: false,
        };
      } catch (error) {
        const refund =
          error instanceof AppError &&
          (error.code === ERROR_CODES.REQUEST_ABORTED ||
            error.code === ERROR_CODES.TOOL_VALIDATION_ERROR);
        await recordSearchOutcome({
          userId,
          success: false,
          refundReservation: refund,
          config,
        }).catch(() => {});
        throw error;
      }
    },
    signal
  );
}

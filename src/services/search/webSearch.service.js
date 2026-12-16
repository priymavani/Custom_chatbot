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

function truncateText(text, maxLen = 450) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

function canonicalizeUrlForDedup(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.origin.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

export function normalizeWebSearchResponse(rawPayload, { query, maxResults = 5 } = {}) {
  const seenUrls = new Set();
  const normalizedResults = [];

  const pushCandidate = (candidate, fallbackType = "organic") => {
    if (normalizedResults.length >= maxResults) return;
    const safeUrl = sanitizeHttpUrl(candidate?.url || candidate?.link);
    if (!safeUrl) return;

    const canonical = canonicalizeUrlForDedup(safeUrl);
    if (seenUrls.has(canonical)) return;
    seenUrls.add(canonical);

    const title = truncateText(candidate?.title || extractDomainFromUrl(safeUrl) || "Web Result", 160);
    const snippet = truncateText(
      candidate?.snippet || candidate?.answer || candidate?.description || "",
      450
    );

    normalizedResults.push({
      id: `S${normalizedResults.length + 1}`,
      title,
      url: safeUrl,
      snippet,
      domain: extractDomainFromUrl(safeUrl),
      publishedAt: candidate?.date || candidate?.publishedAt || null,
      sourceType: fallbackType,
    });
  };

  let answerBox = null;
  if (rawPayload?.answer_box && typeof rawPayload.answer_box === "object") {
    const box = rawPayload.answer_box;
    const answerText = truncateText(
      box.answer || box.snippet || box.result || (Array.isArray(box.list) ? box.list.join("; ") : ""),
      500
    );
    const boxUrl = sanitizeHttpUrl(box.link || box.url);
    if (answerText || boxUrl) {
      answerBox = {
        type: box.type || "answer_box",
        title: truncateText(box.title || "", 160) || null,
        answer: answerText || null,
        url: boxUrl || null,
        domain: boxUrl ? extractDomainFromUrl(boxUrl) : null,
      };
      if (boxUrl && answerText) {
        pushCandidate(
          {
            title: box.title || "Direct Answer",
            url: boxUrl,
            snippet: answerText,
          },
          "answer_box"
        );
      }
    }
  }

  let knowledgeGraph = null;
  if (rawPayload?.knowledge_graph && typeof rawPayload.knowledge_graph === "object") {
    const kg = rawPayload.knowledge_graph;
    const kgUrl = sanitizeHttpUrl(kg.source?.link || kg.website);
    const kgDesc = truncateText(kg.description || "", 500);
    if (kg.title || kgDesc) {
      knowledgeGraph = {
        title: truncateText(kg.title || "", 160) || null,
        entityType: truncateText(kg.type || "", 100) || null,
        description: kgDesc || null,
        url: kgUrl || null,
      };
      if (kgUrl && kgDesc) {
        pushCandidate(
          {
            title: kg.title || "Reference",
            url: kgUrl,
            snippet: kgDesc,
          },
          "knowledge_graph"
        );
      }
    }
  }

  const organic = Array.isArray(rawPayload?.organic_results)
    ? rawPayload.organic_results
    : [];
  for (const item of organic) {
    if (normalizedResults.length >= maxResults) break;
    pushCandidate(item, "organic");
  }

  const news = Array.isArray(rawPayload?.news_results) ? rawPayload.news_results : [];
  for (const item of news) {
    if (normalizedResults.length >= maxResults) break;
    pushCandidate(item, "news");
  }

  return {
    query: String(query || "").trim(),
    results: normalizedResults,
    answerBox,
    knowledgeGraph,
    retrievedAt: new Date().toISOString(),
  };
}

export async function performWebSearch({
  query,
  hl,
  gl,
  userId = null,
  signal,
  bypassCache = false,
  config = getSearchConfig(),
  fetchImpl,
}) {
  if (!config.webSearchEnabled) {
    throw new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "Web search is currently disabled or unconfigured.",
      { status: 503, retryable: false }
    );
  }

  const cleanQuery = String(query || "").trim();
  const effectiveHl = hl || config.defaultHl || "en";
  const effectiveGl = gl || config.defaultGl || "in";
  const limit = config.maxSearchResults || 5;

  if (!bypassCache) {
    const cached = await getCachedSearchResult({
      engine: "google",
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
    engine: "google",
    query: cleanQuery,
    hl: effectiveHl,
    gl: effectiveGl,
    limit,
  });

  return dedupeInFlightSearch(
    cacheKey,
    async () => {
      await reserveSearchQuota({ userId, searchType: "web", config });

      try {
        const raw = await executeSerpApiRequest({
          engine: "google",
          query: cleanQuery,
          hl: effectiveHl,
          gl: effectiveGl,
          num: limit,
          timeoutMs: config.serpTimeoutMs,
          signal,
          config,
          fetchImpl,
        });

        const normalized = normalizeWebSearchResponse(raw, {
          query: cleanQuery,
          maxResults: limit,
        });

        await setCachedSearchResult({
          engine: "google",
          query: cleanQuery,
          hl: effectiveHl,
          gl: effectiveGl,
          limit,
          results: normalized,
          ttlMinutes: config.searchCacheTtlMinutes,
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

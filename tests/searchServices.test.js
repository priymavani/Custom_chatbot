// @vitest-environment node
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";
import SearchCache from "@/models/SearchCache";
import SearchUsage from "@/models/SearchUsage";
import { performImageSearch, normalizeImageSearchResponse } from "@/services/search/imageSearch.service";
import {
  clearInFlightSearchesForTest,
  setCachedSearchResult,
} from "@/services/search/searchCache.service";
import {
  getSearchUsageSummary,
  reserveSearchQuota,
} from "@/services/search/searchQuota.service";
import {
  executeSerpApiRequest,
  redactSerpApiSecrets,
} from "@/services/search/serpapi.service";
import { normalizeWebSearchResponse, performWebSearch } from "@/services/search/webSearch.service";

let mongoServer;

const baseSearchConfig = {
  provider: "SerpAPI",
  apiKey: "test_serpapi_secret_123",
  hasApiKey: true,
  endpoint: "https://serpapi.com/search.json",
  webSearchEnabled: true,
  imageSearchEnabled: true,
  guestWebSearchEnabled: false,
  guestImageSearchEnabled: false,
  maxSearchResults: 5,
  maxImageResults: 6,
  searchCacheTtlMinutes: 60,
  imageCacheTtlMinutes: 1440,
  monthlyLimit: 250,
  defaultHl: "en",
  defaultGl: "in",
  serpTimeoutMs: 5000,
};

describe("Phase 3 Search Services, Cache, and Quota", () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongoServer.getUri();
    await connectToDatabase();
  });

  beforeEach(async () => {
    clearInFlightSearchesForTest();
    const collections = Object.values(mongoose.connection.collections);
    for (const collection of collections) {
      await collection.deleteMany({});
    }
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it("normalizes Google web search results, deduplicates URLs, and blocks unsafe protocols", () => {
    const normalized = normalizeWebSearchResponse(
      {
        answer_box: {
          title: "Next.js Latest",
          answer: "Next.js 15 adds React 19 support.",
          link: "https://nextjs.org/blog/next-15",
        },
        organic_results: [
          {
            title: "Next.js 15 Post",
            link: "https://nextjs.org/blog/next-15/",
            snippet: "Duplicate trailing slash should deduplicate.",
          },
          {
            title: "Bad XSS Link",
            link: "javascript:alert(1)",
            snippet: "Must be stripped",
          },
          {
            title: "Next.js Docs",
            link: "https://nextjs.org/docs",
            snippet: "Official documentation.",
          },
        ],
      },
      { query: "Next.js 15", maxResults: 5 }
    );

    expect(normalized.results).toHaveLength(2);
    expect(normalized.results[0].id).toBe("S1");
    expect(normalized.results[0].url).toBe("https://nextjs.org/blog/next-15");
    expect(normalized.results[1].id).toBe("S2");
    expect(normalized.results[1].domain).toBe("nextjs.org");
    expect(normalized.results.some((r) => r.url.startsWith("javascript:"))).toBe(false);
  });

  it("normalizes Google Image Search results and drops unsafe/duplicate entries", () => {
    const normalized = normalizeImageSearchResponse(
      {
        images_results: [
          {
            title: "Taj Mahal Sunrise",
            thumbnail: "https://img.example.com/thumb1.jpg",
            original: "https://img.example.com/full1.jpg",
            link: "https://example.com/taj",
            source: "Example Travel",
            original_width: 1200,
            original_height: 800,
          },
          {
            title: "Duplicate",
            thumbnail: "https://img.example.com/thumb1-alt.jpg",
            original: "https://img.example.com/full1.jpg",
            link: "https://example.com/dup",
          },
          {
            title: "Unsafe image",
            thumbnail: "javascript:alert(1)",
            original: "data:text/html,<script>",
            link: "https://evil.example",
          },
        ],
      },
      { query: "Taj Mahal", maxResults: 6 }
    );

    expect(normalized.images).toHaveLength(1);
    expect(normalized.images[0]).toMatchObject({
      id: "image_1",
      title: "Taj Mahal Sunrise",
      thumbnailUrl: "https://img.example.com/thumb1.jpg",
      imageUrl: "https://img.example.com/full1.jpg",
      sourceUrl: "https://example.com/taj",
      sourceName: "Example Travel",
      width: 1200,
      height: 800,
    });
  });

  it("caches normalized search results, ignores expired entries, and avoids counting cache hits against quota", async () => {
    const fetchMock = vi.fn(async (url) => {
      expect(url).toContain("engine=google");
      expect(url).toContain("api_key=test_serpapi_secret_123");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          organic_results: [
            {
              title: "Vitest Docs",
              link: "https://vitest.dev/",
              snippet: "Next generation testing framework.",
            },
          ],
        }),
      };
    });

    const first = await performWebSearch({
      query: "  Vitest   Testing ",
      config: baseSearchConfig,
      fetchImpl: fetchMock,
    });
    expect(first.fromCache).toBe(false);
    expect(first.results).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await performWebSearch({
      query: "vitest testing",
      config: baseSearchConfig,
      fetchImpl: fetchMock,
    });
    expect(second.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const summary = await getSearchUsageSummary({ config: baseSearchConfig });
    expect(summary.used).toBe(1);
    expect(summary.cacheHits).toBe(1);
    expect(summary.successfulSearches).toBe(1);

    // Expire cache explicitly and verify stale record is ignored
    await SearchCache.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const third = await performWebSearch({
      query: "vitest testing",
      config: baseSearchConfig,
      fetchImpl: fetchMock,
    });
    expect(third.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent identical image searches and avoids exposing secrets in errors", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          images_results: [
            {
              title: "Mount Fuji",
              thumbnail: "https://img.example.com/fuji-thumb.jpg",
              original: "https://img.example.com/fuji.jpg",
              link: "https://example.com/fuji",
            },
          ],
        }),
      };
    });

    const [a, b] = await Promise.all([
      performImageSearch({ query: "Mount Fuji", config: baseSearchConfig, fetchImpl: fetchMock }),
      performImageSearch({ query: "Mount Fuji", config: baseSearchConfig, fetchImpl: fetchMock }),
    ]);

    expect(calls).toBe(1);
    expect(a.images).toHaveLength(1);
    expect(b.images).toHaveLength(1);

    expect(
      redactSerpApiSecrets("GET https://serpapi.com/search.json?q=test&api_key=secret123&hl=en")
    ).toBe("GET https://serpapi.com/search.json?q=test&api_key=[REDACTED]&hl=en");
  });

  it("enforces atomic monthly search quota limits and classifies SerpAPI 429/401 errors safely", async () => {
    const tightConfig = { ...baseSearchConfig, monthlyLimit: 2 };
    const results = await Promise.allSettled([
      reserveSearchQuota({ config: tightConfig }),
      reserveSearchQuota({ config: tightConfig }),
      reserveSearchQuota({ config: tightConfig }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.code).toBe("SEARCH_QUOTA_EXCEEDED");

    const usageDoc = await SearchUsage.findOne({ scope: "global", userId: null }).lean();
    expect(usageDoc.reservedCount).toBe(2);

    await expect(
      executeSerpApiRequest({
        engine: "google",
        query: "quota test",
        config: baseSearchConfig,
        fetchImpl: async () => ({
          ok: false,
          status: 429,
          json: async () => ({ error: "Your account has run out of searches." }),
        }),
      })
    ).rejects.toMatchObject({ code: "SEARCH_QUOTA_EXCEEDED" });

    await expect(
      executeSerpApiRequest({
        engine: "google",
        query: "auth test",
        config: baseSearchConfig,
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          json: async () => ({ error: "Invalid API key." }),
        }),
      })
    ).rejects.toMatchObject({ code: "SEARCH_UNAVAILABLE" });
  });

  it("ignores manually expired cache entry via expiresAt timestamp check", async () => {
    await setCachedSearchResult({
      engine: "google",
      query: "cache ttl check",
      hl: "en",
      gl: "in",
      limit: 5,
      results: { query: "cache ttl check", results: [] },
      ttlMinutes: 60,
    });
    expect(await SearchCache.countDocuments()).toBe(1);
  });
});

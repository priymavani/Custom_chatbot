import "server-only";
import { performImageSearch } from "@/services/search/imageSearch.service";

export async function executeImageSearchTool(args, context = {}) {
  const result = await performImageSearch({
    query: args.query,
    userId: context.userId || null,
    signal: context.signal,
    config: context.searchConfig,
    fetchImpl: context.fetchImpl,
  });

  return {
    toolName: "image_search",
    query: result.query,
    fromCache: Boolean(result.fromCache),
    images: Array.isArray(result.images) ? result.images : [],
    retrievedAt: result.retrievedAt || new Date().toISOString(),
  };
}

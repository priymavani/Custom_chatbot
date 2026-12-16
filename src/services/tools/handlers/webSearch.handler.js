import "server-only";
import { performWebSearch } from "@/services/search/webSearch.service";

export async function executeWebSearchTool(args, context = {}) {
  const result = await performWebSearch({
    query: args.query,
    userId: context.userId || null,
    signal: context.signal,
    config: context.searchConfig,
    fetchImpl: context.fetchImpl,
  });

  return {
    toolName: "web_search",
    query: result.query,
    fromCache: Boolean(result.fromCache),
    results: Array.isArray(result.results) ? result.results : [],
    answerBox: result.answerBox || null,
    knowledgeGraph: result.knowledgeGraph || null,
    retrievedAt: result.retrievedAt || new Date().toISOString(),
  };
}

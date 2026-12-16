import "server-only";
import { retrieveRelevantDocumentChunks } from "@/services/documents/documentRetrieval.service";

export async function handleDocumentSearchTool(
  args,
  {
    userId = null,
    conversationId = null,
    attachmentIds = [],
    signal,
    embeddingProviderFn,
  } = {}
) {
  if (!userId) {
    return {
      results: [],
      documentSources: [],
      message: "Authentication is required to search uploaded documents.",
    };
  }

  const targetIds =
    Array.isArray(args.attachmentIds) && args.attachmentIds.length > 0
      ? args.attachmentIds
      : attachmentIds;

  const retrieved = await retrieveRelevantDocumentChunks({
    userId,
    conversationId,
    attachmentIds: targetIds,
    query: args.query,
    limit: args.limit || 5,
    signal,
    embeddingProviderFn,
  });

  return {
    query: args.query,
    documentSources: retrieved.documentSources,
    results: retrieved.chunks.map((c) => ({
      id: c.id,
      attachmentId: c.attachmentId,
      fileName: c.fileName,
      pageStart: c.pageStart,
      pageEnd: c.pageEnd,
      sectionTitle: c.sectionTitle,
      lineStart: c.lineStart,
      lineEnd: c.lineEnd,
      excerpt: c.text,
      isTruncated: c.isTruncated,
    })),
  };
}

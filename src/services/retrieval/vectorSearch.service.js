import "server-only";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import ContextChunk from "@/models/ContextChunk";
import Memory from "@/models/Memory";

/**
 * Executes an optional MongoDB Atlas `$vectorSearch` query scoped strictly to userId.
 * Returns `{ supported: false, results: [] }` gracefully when Atlas Vector Search
 * is disabled or unavailable on the connected MongoDB deployment.
 */
export async function searchMemoriesWithAtlasVector({
  userId,
  queryVector,
  limit = 10,
  contextConfig = getContextConfig(),
} = {}) {
  if (
    !contextConfig.atlasVectorSearchEnabled ||
    !Array.isArray(queryVector) ||
    !userId
  ) {
    return { supported: false, results: [] };
  }

  try {
    await connectToDatabase();
    const userObjectId = toObjectId(userId, "userId");
    const docs = await Memory.aggregate([
      {
        $vectorSearch: {
          index: contextConfig.atlasMemoryVectorIndex,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(limit * 4, 25),
          limit,
          filter: {
            userId: userObjectId,
            status: "active",
          },
        },
      },
      {
        $match: {
          userId: userObjectId,
          status: "active",
        },
      },
      {
        $project: {
          category: 1,
          key: 1,
          value: 1,
          description: 1,
          source: 1,
          importance: 1,
          updatedAt: 1,
          embeddingModel: 1,
          embeddingDimensions: 1,
          vectorScore: { $meta: "vectorSearchScore" },
        },
      },
    ]);

    return { supported: true, results: docs };
  } catch {
    return { supported: false, results: [] };
  }
}

export async function searchChunksWithAtlasVector({
  userId,
  queryVector,
  limit = 10,
  contextConfig = getContextConfig(),
} = {}) {
  if (
    !contextConfig.atlasVectorSearchEnabled ||
    !Array.isArray(queryVector) ||
    !userId
  ) {
    return { supported: false, results: [] };
  }

  try {
    await connectToDatabase();
    const userObjectId = toObjectId(userId, "userId");
    const docs = await ContextChunk.aggregate([
      {
        $vectorSearch: {
          index: contextConfig.atlasHistoryVectorIndex,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(limit * 5, 40),
          limit,
          filter: {
            userId: userObjectId,
            status: "active",
          },
        },
      },
      {
        $match: {
          userId: userObjectId,
          status: "active",
        },
      },
      {
        $project: {
          conversationId: 1,
          conversationTitle: 1,
          messageIds: 1,
          startSequence: 1,
          endSequence: 1,
          text: 1,
          sourceRevision: 1,
          estimatedTokenCount: 1,
          updatedAt: 1,
          vectorScore: { $meta: "vectorSearchScore" },
        },
      },
    ]);

    return { supported: true, results: docs };
  } catch {
    return { supported: false, results: [] };
  }
}

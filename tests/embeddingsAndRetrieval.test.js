// @vitest-environment node
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import Memory from "@/models/Memory";
import Message from "@/models/Message";
import User from "@/models/User";
import { clearUserHistoricalIndexes } from "@/services/context/contextInvalidation.service";
import { ensureMemoryEmbedding } from "@/services/embeddings/embedding.service";
import {
  clearEmbeddingPipelineCacheForTest,
  embedTextWithLocalModel,
} from "@/services/embeddings/localEmbedding.provider";
import {
  cosineSimilarity,
  isValidVector,
  normalizeVector,
} from "@/services/embeddings/similarity.service";
import { deleteUserMemoryById, upsertUserMemory } from "@/services/memory/memory.service";
import { retrieveRelevantMemories } from "@/services/memory/memoryRetrieval.service";
import {
  indexConversationTurnChunks,
  retrieveHistoricalChunks,
} from "@/services/retrieval/historicalRetrieval.service";

let mongoServer;

/**
 * Deterministic 384-dim semantic embedding fixture mapping related concepts to
 * aligned orthogonal basis clusters so tests run fast without network downloads.
 */
function deterministicEmbedder(text) {
  const vec = new Array(384).fill(0);
  const lower = String(text || "").toLowerCase();

  // Cluster A: Frontend/UI/React/Next.js
  if (/react|next\.js|tailwind|frontend|ui|javascript/.test(lower)) vec[0] += 1;
  // Cluster B: Backend/MongoDB/Inventory/StockMaster/Database
  if (/database|mongodb|inventory|stockmaster|schema|persistence/.test(lower)) vec[1] += 1;
  // Cluster C: Identity / Name / Priy
  if (/name|priy|identity|who am i/.test(lower)) vec[2] += 1;
  // Cluster D: Python / ML
  if (/python|pytorch|machine learning/.test(lower)) vec[3] += 1;

  if (vec[0] === 0 && vec[1] === 0 && vec[2] === 0 && vec[3] === 0) {
    vec[4] = 1;
  }

  return normalizeVector(vec);
}

const semanticTestContextConfig = {
  advancedContextEnabled: true,
  embeddingsEnabled: true,
  embeddingProvider: "local",
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  embeddingDimensions: 384,
  embeddingTimeoutMs: 5000,
  embeddingMaxTextLength: 4000,
  semanticRetrievalEnabled: true,
  semanticRetrievalMode: "hybrid",
  semanticRetrievalTopK: 5,
  semanticSimilarityThreshold: 0.45,
  historicalContextTokenBudget: 800,
  historicalCandidateLimit: 100,
  atlasVectorSearchEnabled: false,
  safetyMarginTokens: 128,
  summaryKeepRecentMessages: 12,
};

describe("Phase 5 Embeddings, Similarity, Hybrid Retrieval & Cross-Chat History", () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongoServer.getUri();
    await connectToDatabase();
  });

  beforeEach(async () => {
    clearEmbeddingPipelineCacheForTest();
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

  it("validates vectors, computes deterministic cosine similarity, and reuses lazy embedding pipeline", async () => {
    expect(isValidVector([1, NaN])).toBe(false);
    expect(normalizeVector([0, 0, 0])).toBeNull();
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);

    const pipelineMock = vi.fn(async () => async () => ({
      data: new Float32Array([1, ...new Array(383).fill(0)]),
    }));

    const v1 = await embedTextWithLocalModel("hello", {
      pipelineLoader: pipelineMock,
    });
    expect(v1).toHaveLength(384);

    // Dimension mismatch fails cleanly with normalized error code
    await expect(
      embedTextWithLocalModel("bad dim", {
        expectedDimensions: 384,
        pipelineLoader: async () => async () => ({ data: new Float32Array([1, 2, 3]) }),
      })
    ).rejects.toMatchObject({ code: "EMBEDDING_DIMENSION_MISMATCH" });

    // Timeout handling
    await expect(
      embedTextWithLocalModel("slow", {
        timeoutMs: 20,
        pipelineLoader: async () => async () =>
          new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 200)),
      })
    ).rejects.toMatchObject({ code: "EMBEDDING_GENERATION_FAILED" });
  });

  it("caches memory embeddings by hash, invalidates on update, removes on delete, and falls back to keywords when embeddings fail", async () => {
    const user = await User.create({
      name: "Priy",
      email: "semanticmem@example.com",
      passwordHash: "hash",
    });
    const userId = String(user._id);

    const embedSpy = vi.fn(async (txt) => deterministicEmbedder(txt));

    const created = await upsertUserMemory(
      userId,
      {
        category: "projects",
        key: "projects.frontend.ui",
        value: "React UI components",
        description: "Builds modular React and JavaScript interfaces.",
      },
      {
        source: "explicit",
        contextConfig: semanticTestContextConfig,
        embeddingProviderFn: embedSpy,
      }
    );

    expect(embedSpy).toHaveBeenCalledTimes(1);
    const savedDoc = await Memory.findById(created.memory.id).select("+embedding").lean();
    expect(savedDoc.embeddingStatus).toBe("ready");
    expect(savedDoc.embedding).toHaveLength(384);

    // Calling ensureMemoryEmbedding again on unchanged doc must skip re-embedding
    const noopEmb = await ensureMemoryEmbedding(savedDoc, {
      contextConfig: semanticTestContextConfig,
      providerFn: embedSpy,
    });
    expect(noopEmb.skipped).toBe(true);
    expect(embedSpy).toHaveBeenCalledTimes(1);

    // Semantic query with zero overlapping keywords ("tailwind next.js frontend") still ranks React/JS memory high
    const irrelevant = await upsertUserMemory(
      userId,
      {
        category: "skills",
        key: "skills.pytorch",
        value: "PyTorch",
        description: "Trains Python deep learning models.",
      },
      {
        source: "manual",
        contextConfig: semanticTestContextConfig,
        embeddingProviderFn: embedSpy,
      }
    );

    const retrieved = await retrieveRelevantMemories({
      userId,
      ownerType: "user",
      userPreferences: { memoryEnabled: true },
      query: "Help me style my Next.js Tailwind UI",
      contextConfig: semanticTestContextConfig,
      embeddingProviderFn: embedSpy,
    });

    expect(retrieved.mode).toBe("hybrid");
    expect(retrieved.memories[0].id).toBe(created.memory.id);
    expect(irrelevant.memory.id).not.toBe(created.memory.id);

    // Keyword fallback when embedding provider fails
    const keywordFallback = await retrieveRelevantMemories({
      userId,
      ownerType: "user",
      userPreferences: { memoryEnabled: true },
      query: "PyTorch",
      contextConfig: semanticTestContextConfig,
      embeddingProviderFn: async () => {
        throw new Error("Offline model failure");
      },
    });
    expect(keywordFallback.mode).toBe("keyword_fallback");
    expect(keywordFallback.memories.some((m) => m.key === "skills.pytorch")).toBe(true);

    // Deleting memory deletes its embedding completely
    await deleteUserMemoryById(userId, created.memory.id);
    expect(await Memory.findById(created.memory.id)).toBeNull();
  });

  it("retrieves opt-in cross-conversation chunks semantically, blocks when disabled, and isolates users & temporary chats", async () => {
    const userA = await User.create({
      name: "Priy",
      email: "hist_a@example.com",
      passwordHash: "hash",
    });
    const userB = await User.create({
      name: "Other",
      email: "hist_b@example.com",
      passwordHash: "hash",
    });

    const convA = await Conversation.create({
      ownerType: "user",
      userId: userA._id,
      title: "StockMaster Architecture",
      contextRevision: 1,
    });

    await Message.create({
      conversationId: convA._id,
      ownerType: "user",
      userId: userA._id,
      role: "user",
      content: [{ type: "text", text: "I am building StockMaster using MongoDB." }],
      plainText: "I am building StockMaster using MongoDB.",
      sequence: 1,
      status: "completed",
    });
    await Message.create({
      conversationId: convA._id,
      ownerType: "user",
      userId: userA._id,
      role: "assistant",
      content: [{ type: "text", text: "MongoDB fits StockMaster inventory records cleanly." }],
      plainText: "MongoDB fits StockMaster inventory records cleanly.",
      sequence: 2,
      status: "completed",
    });

    // Temporary conversation must NEVER be indexed
    const tempConv = await Conversation.create({
      ownerType: "user",
      userId: userA._id,
      title: "Temporary",
      isTemporary: true,
    });
    await Message.create({
      conversationId: tempConv._id,
      ownerType: "user",
      userId: userA._id,
      isTemporary: true,
      role: "user",
      content: [{ type: "text", text: "Secret temp MongoDB fact" }],
      plainText: "Secret temp MongoDB fact",
      sequence: 1,
      status: "completed",
    });

    const tempIdx = await indexConversationTurnChunks({
      userId: String(userA._id),
      conversation: tempConv,
      userPreferences: { crossChatHistoryEnabled: true },
      contextConfig: semanticTestContextConfig,
      providerFn: deterministicEmbedder,
    });
    expect(tempIdx.skipped).toBe(true);

    // Index Conv A when opted in
    const idx = await indexConversationTurnChunks({
      userId: String(userA._id),
      conversation: convA,
      userPreferences: { crossChatHistoryEnabled: true },
      contextConfig: semanticTestContextConfig,
      providerFn: deterministicEmbedder,
    });
    expect(idx.indexedCount).toBe(1);

    // Disabled by default -> returns empty chunks
    const disabledRes = await retrieveHistoricalChunks({
      userId: String(userA._id),
      activeConversationId: null,
      query: "Which database did we choose for my inventory project?",
      userPreferences: { crossChatHistoryEnabled: false },
      contextConfig: semanticTestContextConfig,
      providerFn: deterministicEmbedder,
    });
    expect(disabledRes.disabled).toBe(true);
    expect(disabledRes.chunks).toHaveLength(0);

    // Enabled -> retrieves Conv A chunk with provenance
    const hitRes = await retrieveHistoricalChunks({
      userId: String(userA._id),
      activeConversationId: null,
      query: "Which database did we choose for my inventory project?",
      userPreferences: { crossChatHistoryEnabled: true },
      contextConfig: semanticTestContextConfig,
      providerFn: deterministicEmbedder,
    });
    expect(hitRes.disabled).toBe(false);
    expect(hitRes.chunks).toHaveLength(1);
    expect(hitRes.chunks[0].conversationTitle).toBe("StockMaster Architecture");

    // Cross-user isolation: User B gets 0 results
    const userBRes = await retrieveHistoricalChunks({
      userId: String(userB._id),
      activeConversationId: null,
      query: "StockMaster database",
      userPreferences: { crossChatHistoryEnabled: true },
      contextConfig: semanticTestContextConfig,
      providerFn: deterministicEmbedder,
    });
    expect(userBRes.chunks).toHaveLength(0);

    // Clearing historical indexes removes all user chunks cleanly
    const cleared = await clearUserHistoricalIndexes(String(userA._id));
    expect(cleared.deletedChunks).toBe(1);
    expect(await ContextChunk.countDocuments({ userId: userA._id })).toBe(0);
  });
});

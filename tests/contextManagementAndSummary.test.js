// @vitest-environment node
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import ConversationSummary from "@/models/ConversationSummary";
import ExecutionTrace from "@/models/ExecutionTrace";
import Message from "@/models/Message";
import User from "@/models/User";
import {
  buildContext,
  estimateTokens,
  recalculateToolRoundContextBudget,
} from "@/services/context/contextBuilder";
import { allocateContextBudget } from "@/services/context/contextBudget.service";
import { deduplicateContextElements } from "@/services/context/contextDeduplication.service";
import {
  invalidateConversationDerivedContext,
} from "@/services/context/contextInvalidation.service";
import { resolveContextPriorityWeights } from "@/services/context/contextPriority.service";
import { deleteConversation } from "@/services/conversation/conversation.service";
import { ensureRollingConversationSummary } from "@/services/summary/conversationSummary.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

let mongoServer;

const baseAiConfig = {
  model: "openai/gpt-oss-20b",
  maxOutputTokens: 500,
  contextTokenBudget: 3000,
};

const testContextConfig = {
  advancedContextEnabled: true,
  recentMessageLimit: 20,
  safetyMarginTokens: 128,
  summarizationEnabled: true,
  summaryTriggerMessageCount: 8,
  summaryMaxOutputTokens: 256,
  summaryContextTokenBudget: 400,
  summaryKeepRecentMessages: 4,
  summaryTimeoutMs: 5000,
};

describe("Phase 5 Context Management, Tokenizer, Priority & Rolling Summarization", () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongoServer.getUri();
    await connectToDatabase();
  });

  beforeEach(async () => {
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

  it("allocates budgets dynamically, preserves mandatory prompt & tools, and recalculates after tool rounds", () => {
    expect(estimateTokens("Hello NovaChat!")).toBeGreaterThan(0);

    const plan = allocateContextBudget({
      totalBudget: 4000,
      reservedOutputTokens: 1000,
      systemTokens: 300,
      latestUserTokens: 50,
      toolSchemaTokens: 200,
      toolItemsTokens: 100,
      memoryDesiredTokens: 150,
      summaryDesiredTokens: 0,
      historicalDesiredTokens: 0,
      contextConfig: { safetyMarginTokens: 200 },
    });

    expect(plan.mandatoryFit).toBe(true);
    expect(plan.allocations.memoryBudget).toBe(150);
    // Unused summary & historical allocations flow into recentHistoryBudget
    expect(plan.allocations.recentHistoryBudget).toBeGreaterThan(1500);

    const priority = resolveContextPriorityWeights({
      query: "Which database did we choose in our earlier chat?",
      hasSummary: true,
      hasMemories: true,
      hasHistorical: true,
    });
    expect(priority.mode).toBe("historical_recall");
    expect(priority.weights.historical).toBeGreaterThan(priority.weights.recent);

    // Recalculating after oversized tool output trims output cleanly without breaking call_id
    const recalc = recalculateToolRoundContextBudget({
      instructions: "System prompt",
      inputItems: [
        { role: "user", content: "Search docs" },
        { type: "function_call", call_id: "fc_1", name: "web_search", arguments: "{}" },
        {
          type: "function_call_output",
          call_id: "fc_1",
          output: Array.from({ length: 400 }, (_, i) => `snippet_${i}`).join(" "),
        },
      ],
      tools: [],
      totalBudget: 600,
      reservedOutputTokens: 200,
      contextConfig: { safetyMarginTokens: 32 },
    });

    expect(recalc.trimmed).toBe(true);
    expect(recalc.inputItems[2].call_id).toBe("fc_1");
    expect(recalc.inputItems[2].output).toContain("Truncated");

    expect(() =>
      buildContext({
        messages: [
          {
            role: "user",
            content: Array.from({ length: 300 }, (_, i) => `word_${i}`).join(" "),
          },
        ],
        config: { maxOutputTokens: 400, contextTokenBudget: 600 },
        systemPrompt: "System",
      })
    ).toThrow(AppError);
  });

  it("deduplicates repeated memories, overlapping historical chunks, and covered summary ranges", () => {
    const deduped = deduplicateContextElements({
      memories: [
        { key: "identity.preferred_name", description: "Name is Priy" },
        { key: "identity.preferred_name", description: "Duplicate" },
      ],
      activeConversationId: "conv_1",
      coveredThroughSequence: 10,
      recentMessages: [
        { role: "user", content: "I am currently building NovaChat with Next.js and MongoDB." },
      ],
      historicalChunks: [
        {
          conversationId: "conv_1",
          startSequence: 1,
          endSequence: 6,
          text: "Already summarized in conv_1",
        },
        {
          conversationId: "conv_2",
          startSequence: 1,
          endSequence: 2,
          text: "I am currently building NovaChat with Next.js and MongoDB.",
        },
        {
          conversationId: "conv_2",
          startSequence: 3,
          endSequence: 4,
          text: "User chose Vitest for automated testing.",
        },
      ],
    });

    expect(deduped.memories).toHaveLength(1);
    expect(deduped.historicalChunks).toHaveLength(1);
    expect(deduped.historicalChunks[0].text).toContain("Vitest");
  });

  it("triggers incremental rolling summarization without re-summarizing covered turns, respects edits, and cleans up on delete", async () => {
    const user = await User.create({
      name: "Priy",
      email: "summary@example.com",
      passwordHash: "hash",
    });
    const conv = await Conversation.create({
      ownerType: "user",
      userId: user._id,
      title: "Architecture Chat",
    });

    // Seed 10 messages (trigger=8, keepRecent=4 -> first 6 messages eligible for initial summary)
    for (let seq = 1; seq <= 10; seq += 1) {
      await Message.create({
        conversationId: conv._id,
        ownerType: "user",
        userId: user._id,
        role: seq % 2 === 1 ? "user" : "assistant",
        content: [{ type: "text", text: `Turn message ${seq} decision: use Next.js` }],
        plainText: `Turn message ${seq} decision: use Next.js`,
        sequence: seq,
        status: "completed",
      });
    }

    const runSummarizer = vi.fn(async ({ deltaMessages }) => ({
      parsed: {
        overview: "Building NovaChat with Next.js.",
        decisions: [`Covered sequences ${deltaMessages[0].sequence}-${deltaMessages[deltaMessages.length - 1].sequence}`],
        requirements: ["Groq exclusive"],
        unresolvedTasks: [],
        relevantFacts: [],
      },
      usage: { inputTokens: 80, outputTokens: 30, totalTokens: 110 },
    }));

    const first = await ensureRollingConversationSummary({
      userId: String(user._id),
      conversation: conv,
      aiConfig: baseAiConfig,
      contextConfig: testContextConfig,
      runSummarizer,
    });

    expect(first.updated).toBe(true);
    expect(first.summaryDoc.coveredFromSequence).toBe(1);
    expect(first.summaryDoc.coveredThroughSequence).toBe(6);
    expect(first.summaryDoc.version).toBe(1);

    // Calling again without new eligible messages must NOT invoke Groq
    const second = await ensureRollingConversationSummary({
      userId: String(user._id),
      conversation: conv,
      aiConfig: baseAiConfig,
      contextConfig: testContextConfig,
      runSummarizer,
    });
    expect(second.updated).toBe(false);
    expect(runSummarizer).toHaveBeenCalledTimes(1);

    // Add 4 more messages (11..14) -> keepRecent=4 covers 11..14, so 7..10 become newly eligible
    for (let seq = 11; seq <= 14; seq += 1) {
      await Message.create({
        conversationId: conv._id,
        ownerType: "user",
        userId: user._id,
        role: seq % 2 === 1 ? "user" : "assistant",
        content: [{ type: "text", text: `Turn message ${seq} added MongoDB persistence` }],
        plainText: `Turn message ${seq} added MongoDB persistence`,
        sequence: seq,
        status: "completed",
      });
    }

    const third = await ensureRollingConversationSummary({
      userId: String(user._id),
      conversation: conv,
      aiConfig: baseAiConfig,
      contextConfig: testContextConfig,
      runSummarizer,
    });
    expect(third.updated).toBe(true);
    expect(third.summaryDoc.version).toBe(2);
    expect(third.summaryDoc.coveredThroughSequence).toBe(10);
    expect(runSummarizer).toHaveBeenCalledTimes(2);
    expect(runSummarizer.mock.calls[1][0].deltaMessages.map((m) => m.sequence)).toEqual([
      7, 8, 9, 10,
    ]);

    // Summarizer failure falls back cleanly to existing active summary without breaking chat
    await ContextChunk.create({
      userId: user._id,
      conversationId: conv._id,
      startSequence: 1,
      endSequence: 2,
      text: "User: Init\nNovaChat: Ok",
      sourceHash: "h1",
      sourceRevision: 1,
    });
    await ExecutionTrace.create({
      userId: user._id,
      conversationId: conv._id,
      requestId: "trace_del_1",
      status: "completed",
      expiresAt: new Date(Date.now() + 86400000),
    });

    // Edit invalidation increments contextRevision and invalidates summary & chunks
    const inv = await invalidateConversationDerivedContext({
      userId: String(user._id),
      conversationId: String(conv._id),
      fromSequence: 2,
    });
    expect(inv.contextRevision).toBe(2);
    const activeAfterEdit = await ConversationSummary.findOne({
      conversationId: conv._id,
      status: "active",
    });
    expect(activeAfterEdit).toBeNull();

    // Failing summarizer leaves chat graceful
    const updatedConv = await Conversation.findById(conv._id).lean();
    const failedSum = await ensureRollingConversationSummary({
      userId: String(user._id),
      conversation: updatedConv,
      aiConfig: baseAiConfig,
      contextConfig: testContextConfig,
      runSummarizer: async () => {
        throw new Error(ERROR_CODES.SUMMARY_GENERATION_FAILED);
      },
    });
    expect(failedSum.failed).toBe(true);
    expect(failedSum.summaryText).toBe("");

    // Deleting conversation removes derived summaries, chunks, and traces permanently
    await deleteConversation(String(user._id), String(conv._id));
    expect(await ConversationSummary.countDocuments({ conversationId: conv._id })).toBe(0);
    expect(await ContextChunk.countDocuments({ conversationId: conv._id })).toBe(0);
    expect(await ExecutionTrace.countDocuments({ conversationId: conv._id })).toBe(0);
  });
});

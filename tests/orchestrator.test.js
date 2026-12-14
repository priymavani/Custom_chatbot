// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import User from "@/models/User";
import { startAuthenticatedChatTurn } from "@/services/ai/orchestrator";
import { SSE_EVENTS } from "@/lib/stream";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import {
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/testDb";

const testConfig = {
  providerName: "Groq",
  baseURL: "https://api.groq.com/openai/v1",
  apiKey: "gsk_test_key",
  model: "openai/gpt-oss-20b",
  modelDisplayName: "GPT-OSS 20B",
  maxOutputTokens: 512,
  contextTokenBudget: 6000,
  reasoningEffort: "low",
  requestLimits: {
    maxMessageLength: 16000,
    maxMessagesPerRequest: 100,
    maxRequestBytes: 256 * 1024,
    requestTimeoutMs: 60000,
    maxPreStreamRetries: 1,
    maxRetryAfterSeconds: 5,
  },
};

describe("orchestrator (Phase 2 MongoDB persistence)", () => {
  let user;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    user = await User.create({
      name: "Priy",
      email: "priy@example.com",
      passwordHash: "hashed",
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("lazily creates conversation, persists messages, and supports idempotent requestId replay", async () => {
    const createStreamSpy = vi.fn().mockResolvedValue({ stream: {}, rateLimitHeaders: null });
    async function* mockProviderEvents() {
      yield { type: "text.delta", text: "Hello " };
      yield { type: "text.delta", text: "Priy!" };
      yield {
        type: "usage",
        usage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 },
      };
      yield { type: "completed", responseId: "resp_1" };
    }

    const session = await startAuthenticatedChatTurn(
      {
        userId: String(user._id),
        payload: {
          conversationId: null,
          message: { content: [{ type: "text", text: "My name is Priy." }] },
          requestId: "req_turn_1",
        },
      },
      {
        config: testConfig,
        createStream: createStreamSpy,
        consumeStream: mockProviderEvents,
      }
    );

    const events = [];
    for await (const ev of session.streamEvents()) {
      events.push(ev);
    }

    expect(events[0].event).toBe(SSE_EVENTS.CONVERSATION_CREATED);
    expect(events[1].event).toBe(SSE_EVENTS.MESSAGE_START);
    expect(events[events.length - 1].event).toBe(SSE_EVENTS.DONE);

    const convId = session.conversation.id;
    const savedMessages = await Message.find({ conversationId: convId }).sort({ sequence: 1 });
    expect(savedMessages).toHaveLength(2);
    expect(savedMessages[0].role).toBe("user");
    expect(savedMessages[0].sequence).toBe(1);
    expect(savedMessages[1].role).toBe("assistant");
    expect(savedMessages[1].sequence).toBe(2);
    expect(savedMessages[1].status).toBe("completed");
    expect(savedMessages[1].content[0].text).toBe("Hello Priy!");
    expect(savedMessages[1].metadata.totalTokens).toBe(25);

    // Retry with the exact same requestId should replay without creating duplicates or calling Groq
    const replay = await startAuthenticatedChatTurn(
      {
        userId: String(user._id),
        payload: {
          conversationId: convId,
          message: { content: "My name is Priy." },
          requestId: "req_turn_1",
        },
      },
      {
        config: testConfig,
        createStream: createStreamSpy,
        consumeStream: mockProviderEvents,
      }
    );

    const replayEvents = [];
    for await (const ev of replay.streamEvents()) {
      replayEvents.push(ev);
    }

    expect(createStreamSpy).toHaveBeenCalledTimes(1);
    expect(await Message.countDocuments({ conversationId: convId })).toBe(2);
    expect(replayEvents.find((e) => e.event === SSE_EVENTS.TEXT_DELTA).data.text).toBe(
      "Hello Priy!"
    );
  });

  it("prevents concurrent generation on the same conversation", async () => {
    const conv = await Conversation.create({
      userId: user._id,
      title: "Locked Chat",
      activeLock: {
        requestId: "other_req",
        lockedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000),
      },
    });

    await expect(
      startAuthenticatedChatTurn(
        {
          userId: String(user._id),
          payload: {
            conversationId: String(conv._id),
            message: { content: "Hello" },
            requestId: "req_2",
          },
        },
        { config: testConfig }
      )
    ).rejects.toMatchObject({
      code: ERROR_CODES.CONCURRENT_GENERATION,
      status: 409,
    });
  });

  it("persists partial response as stopped on AbortSignal and releases conversation lock", async () => {
    const controller = new AbortController();
    async function* slowStream() {
      yield { type: "text.delta", text: "Partial answer" };
      controller.abort();
      yield { type: "text.delta", text: " never seen" };
    }

    const session = await startAuthenticatedChatTurn(
      {
        userId: String(user._id),
        payload: {
          conversationId: null,
          message: { content: "Explain AI" },
          requestId: "req_abort",
        },
      },
      {
        signal: controller.signal,
        config: testConfig,
        createStream: async () => ({ stream: {} }),
        consumeStream: slowStream,
      }
    );

    for await (const _ev of session.streamEvents()) {
      // consume until abort
    }

    const conv = await Conversation.findById(session.conversation.id);
    expect(conv.activeLock).toBeNull();

    const assistantMsg = await Message.findById(session.assistantMessageId);
    expect(assistantMsg.status).toBe("stopped");
    expect(assistantMsg.content[0].text).toBe("Partial answer");
  });

  it("persists failed status with partial text on mid-stream error", async () => {
    async function* failingStream() {
      yield { type: "text.delta", text: "Partial " };
      throw new AppError(ERROR_CODES.STREAM_INTERRUPTED, "Stream broke mid-way.", {
        status: 502,
        retryable: true,
      });
    }

    const session = await startAuthenticatedChatTurn(
      {
        userId: String(user._id),
        payload: {
          conversationId: null,
          message: { content: "Hi" },
          requestId: "req_fail",
        },
      },
      {
        config: testConfig,
        createStream: async () => ({ stream: {} }),
        consumeStream: failingStream,
      }
    );

    const events = [];
    for await (const ev of session.streamEvents()) {
      events.push(ev);
    }

    expect(events.some((e) => e.event === SSE_EVENTS.ERROR)).toBe(true);
    const assistantMsg = await Message.findById(session.assistantMessageId);
    expect(assistantMsg.status).toBe("failed");
    expect(assistantMsg.content[0].text).toBe("Partial ");
  });
});

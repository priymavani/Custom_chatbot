import { describe, expect, it, vi } from "vitest";
import { startChatOrchestration } from "@/services/ai/orchestrator";
import { SSE_EVENTS } from "@/lib/stream";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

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

describe("orchestrator", () => {
  it("yields normalized SSE events and forwards reasoningEffort to Groq", async () => {
    const createStreamSpy = vi.fn().mockResolvedValue({
      stream: {},
      rateLimitHeaders: { "x-ratelimit-remaining-requests": "29" },
    });

    async function* mockProviderEvents() {
      yield { type: "text.delta", text: "Your name" };
      yield { type: "text.delta", text: " is Priy." };
      yield {
        type: "usage",
        usage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 },
      };
      yield { type: "completed", responseId: "resp_1" };
    }

    const session = await startChatOrchestration(
      {
        conversationId: "conv_1",
        messages: [{ id: "m1", role: "user", content: "What is my name?" }],
      },
      {
        config: testConfig,
        createStream: createStreamSpy,
        consumeStream: mockProviderEvents,
      }
    );

    expect(createStreamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "openai/gpt-oss-20b",
        reasoningEffort: "low",
        maxOutputTokens: 512,
      })
    );

    const events = [];
    for await (const ev of session.streamEvents()) {
      events.push(ev);
    }

    expect(events[0].event).toBe(SSE_EVENTS.MESSAGE_START);
    expect(events[0].data.provider).toBe("Groq");
    expect(events[0].data.model).toBe("GPT-OSS 20B");
    expect(events[0].data.modelId).toBe("openai/gpt-oss-20b");
    expect(events.filter((e) => e.event === SSE_EVENTS.TEXT_DELTA)).toEqual([
      { event: SSE_EVENTS.TEXT_DELTA, data: { text: "Your name" } },
      { event: SSE_EVENTS.TEXT_DELTA, data: { text: " is Priy." } },
    ]);
    expect(events.some((e) => e.event === SSE_EVENTS.USAGE)).toBe(true);
    expect(events[events.length - 2].event).toBe(SSE_EVENTS.MESSAGE_COMPLETED);
    expect(events[events.length - 1].event).toBe(SSE_EVENTS.DONE);
  });

  it("throws MISSING_API_KEY when GROQ_API_KEY is absent", async () => {
    await expect(
      startChatOrchestration(
        {
          conversationId: "conv_1",
          messages: [{ id: "m1", role: "user", content: "Hi" }],
        },
        { config: { ...testConfig, apiKey: "" } }
      )
    ).rejects.toMatchObject({
      code: ERROR_CODES.MISSING_API_KEY,
      status: 503,
    });
  });

  it("emits normalized error and done events when mid-stream fails", async () => {
    async function* failingStream() {
      yield { type: "text.delta", text: "Partial " };
      throw new AppError(ERROR_CODES.STREAM_INTERRUPTED, "Stream broke mid-way.", {
        status: 502,
        retryable: true,
      });
    }

    const session = await startChatOrchestration(
      {
        conversationId: "conv_1",
        messages: [{ id: "m1", role: "user", content: "Hi" }],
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

    const errorEvent = events.find((e) => e.event === SSE_EVENTS.ERROR);
    expect(errorEvent).toBeDefined();
    expect(errorEvent.data.code).toBe(ERROR_CODES.STREAM_INTERRUPTED);
    expect(events[events.length - 1].event).toBe(SSE_EVENTS.DONE);
  });

  it("stops yielding events immediately when AbortSignal is aborted", async () => {
    const controller = new AbortController();

    async function* slowStream() {
      yield { type: "text.delta", text: "First" };
      controller.abort();
      yield { type: "text.delta", text: "ShouldNotAppear" };
    }

    const session = await startChatOrchestration(
      {
        conversationId: "conv_1",
        messages: [{ id: "m1", role: "user", content: "Hi" }],
      },
      {
        signal: controller.signal,
        config: testConfig,
        createStream: async () => ({ stream: {} }),
        consumeStream: slowStream,
      }
    );

    const events = [];
    for await (const ev of session.streamEvents()) {
      events.push(ev);
    }

    const deltas = events
      .filter((e) => e.event === SSE_EVENTS.TEXT_DELTA)
      .map((e) => e.data.text);
    expect(deltas).toEqual(["First"]);
  });
});

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAiConfig, GROQ_BASE_URL } from "@/config/ai.config";
import { getGroqClient, resetGroqClient } from "@/lib/groq";
import {
  consumeGroqStream,
  createGroqResponseStream,
  extractResponseText,
  extractUsageMetadata,
} from "@/services/ai/groq.service";
import { AppError, ERROR_CODES, normalizeError } from "@/utils/errorHandler";

describe("Groq config, client, and streaming service", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetGroqClient();
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_MODEL;
    delete process.env.AI_MAX_OUTPUT_TOKENS;
    delete process.env.AI_CONTEXT_TOKEN_BUDGET;
    delete process.env.AI_REASONING_EFFORT;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetGroqClient();
    vi.restoreAllMocks();
  });

  it("uses Groq defaults and validates environment variables", () => {
    process.env.GROQ_API_KEY = "gsk_example";
    const config = getAiConfig();

    expect(config.providerName).toBe("Groq");
    expect(config.baseURL).toBe("https://api.groq.com/openai/v1");
    expect(config.model).toBe("openai/gpt-oss-20b");
    expect(config.modelDisplayName).toBe("GPT-OSS 20B");
    expect(config.maxOutputTokens).toBe(2048);
    expect(config.contextTokenBudget).toBe(6000);
    expect(config.reasoningEffort).toBe("low");
  });

  it("rejects invalid AI_REASONING_EFFORT or invalid token budget config", () => {
    process.env.AI_REASONING_EFFORT = "extreme";
    expect(() => getAiConfig()).toThrowError(AppError);

    process.env.AI_REASONING_EFFORT = "low";
    process.env.AI_CONTEXT_TOKEN_BUDGET = "1000";
    process.env.AI_MAX_OUTPUT_TOKENS = "2048";
    expect(() => getAiConfig()).toThrowError(AppError);
  });

  it("lazily initializes Groq client with Groq baseURL and fails without GROQ_API_KEY", () => {
    expect(() => getGroqClient()).toThrowError(AppError);

    process.env.GROQ_API_KEY = "gsk_client_1";
    const client1 = getGroqClient();
    const client2 = getGroqClient();

    expect(client1).toBe(client2);
    expect(client1.baseURL).toBe(GROQ_BASE_URL);
    expect(client1.apiKey).toBe("gsk_client_1");
  });

  it("normalizes Groq stream events while filtering out internal reasoning deltas", async () => {
    async function* mockGroqEvents() {
      yield { type: "response.created" };
      yield {
        type: "response.reasoning_summary_text.delta",
        delta: "Internal chain of thought...",
      };
      yield {
        type: "response.reasoning_text.delta",
        delta: "More internal thinking...",
      };
      yield { type: "response.output_text.delta", delta: "Hello " };
      yield { type: "response.output_text.delta", delta: "from Groq!" };
      yield {
        type: "response.completed",
        response: {
          id: "resp_groq_1",
          usage: {
            input_tokens: 30,
            output_tokens: 18,
            total_tokens: 48,
            output_tokens_details: { reasoning_tokens: 10 },
          },
          output: [
            {
              type: "reasoning",
              content: [{ type: "reasoning_text", text: "hidden thought" }],
            },
            {
              type: "message",
              content: [{ type: "output_text", text: "Hello from Groq!" }],
            },
          ],
        },
      };
    }

    const events = [];
    for await (const item of consumeGroqStream(mockGroqEvents())) {
      events.push(item);
    }

    expect(events).toEqual([
      { type: "text.delta", text: "Hello " },
      { type: "text.delta", text: "from Groq!" },
      {
        type: "usage",
        usage: {
          inputTokens: 30,
          outputTokens: 18,
          totalTokens: 48,
          reasoningTokens: 10,
        },
      },
      { type: "completed", responseId: "resp_groq_1" },
    ]);
  });

  it("extracts usage metadata and excludes reasoning items from fallback response text", () => {
    const response = {
      usage: {
        input_tokens: 10,
        output_tokens: 12,
        total_tokens: 22,
        output_tokens_details: { reasoning_tokens: 4 },
      },
      output: [
        { type: "reasoning", content: [{ type: "output_text", text: "secret" }] },
        { type: "message", content: [{ type: "output_text", text: "Visible answer" }] },
      ],
    };

    expect(extractUsageMetadata(response)).toEqual({
      inputTokens: 10,
      outputTokens: 12,
      totalTokens: 22,
      reasoningTokens: 4,
    });
    expect(extractResponseText(response)).toBe("Visible answer");
  });

  it("performs bounded retry respecting retry-after and stops retrying when retry-after exceeds cap", async () => {
    const mockClient = {
      responses: {
        create: vi
          .fn()
          .mockRejectedValueOnce({
            status: 429,
            message: "Rate limit reached",
            headers: new Headers({ "retry-after": "0.01" }),
          })
          .mockImplementationOnce(() => ({
            withResponse: async () => ({
              data: (async function* () {
                yield { type: "response.output_text.delta", delta: "Recovered" };
              })(),
              response: new Response(null, {
                headers: { "x-ratelimit-remaining-requests": "25" },
              }),
            }),
          })),
      },
    };

    const result = await createGroqResponseStream({
      model: "openai/gpt-oss-20b",
      instructions: "System",
      input: [{ role: "user", content: "Hi" }],
      maxOutputTokens: 512,
      reasoningEffort: "low",
      maxPreStreamRetries: 1,
      maxRetryAfterSeconds: 5,
      client: mockClient,
    });

    expect(mockClient.responses.create).toHaveBeenCalledTimes(2);
    expect(result.rateLimitHeaders).toEqual({
      "x-ratelimit-remaining-requests": "25",
    });

    // When retry-after exceeds maxRetryAfterSeconds, fail immediately without sleeping/retrying
    const slowLimitClient = {
      responses: {
        create: vi.fn().mockRejectedValue({
          status: 429,
          message: "Rate limit exceeded",
          headers: new Headers({ "retry-after": "30" }),
        }),
      },
    };

    await expect(
      createGroqResponseStream({
        model: "openai/gpt-oss-20b",
        instructions: "System",
        input: [{ role: "user", content: "Hi" }],
        maxOutputTokens: 512,
        maxPreStreamRetries: 1,
        maxRetryAfterSeconds: 5,
        client: slowLimitClient,
      })
    ).rejects.toMatchObject({
      code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
      status: 429,
      retryAfterSeconds: 30,
    });
    expect(slowLimitClient.responses.create).toHaveBeenCalledTimes(1);
  });

  it("normalizes unsupported model and token limit errors cleanly", () => {
    const modelErr = normalizeError({
      status: 404,
      code: "model_not_found",
      message: "The model openai/unknown does not exist",
    });
    expect(modelErr.code).toBe(ERROR_CODES.UNSUPPORTED_MODEL);
    expect(modelErr.status).toBe(400);

    const tokenErr = normalizeError({
      status: 413,
      code: "tokens_exceeded",
      message: "Request too large for TPM limit",
    });
    expect(tokenErr.code).toBe(ERROR_CODES.TOKEN_LIMIT_EXCEEDED);
    expect(tokenErr.status).toBe(413);
  });
});

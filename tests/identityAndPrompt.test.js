// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_IDENTITY } from "@/config/identity.config";
import { getSystemPrompt } from "@/prompts/systemPrompt";
import { buildContext } from "@/services/context/contextBuilder";
import {
  startAuthenticatedChatTurn,
  startGuestChatTurn,
  startLockedAssistantStream,
} from "@/services/ai/orchestrator";
import { registerUser } from "@/services/auth/auth.service";
import { createGuestSession } from "@/services/guest/guestSession.service";
import { getOrCreateGuestConversation } from "@/services/guest/guestChat.service";
import { createConversation } from "@/services/conversation/conversation.service";
import { createMessageWithSequence } from "@/services/message/message.service";
import {
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/testDb";

const testAiConfig = {
  providerName: "Groq",
  baseURL: "https://api.groq.com/openai/v1",
  apiKey: "gsk_test_key",
  model: "openai/gpt-oss-20b",
  modelDisplayName: "GPT-OSS 20B",
  maxOutputTokens: 1024,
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

const testGuestConfig = {
  enabled: true,
  cookieName: "novachat_guest_session",
  maxRequests: 2,
  ttlHours: 24,
  ttlMs: 24 * 60 * 60 * 1000,
  maxMessageLength: 2000,
  maxOutputTokens: 1024,
};

describe("NovaChat Identity & System Prompt Injection", () => {
  beforeAll(async () => {
    process.env.BCRYPT_SALT_ROUNDS = "4";
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("defines NovaChat and Priy Mavani in centralized identity config and system prompt", () => {
    expect(ASSISTANT_IDENTITY.name).toBe("NovaChat");
    expect(ASSISTANT_IDENTITY.developer).toBe("Priy Mavani");

    const prompt = getSystemPrompt();
    expect(prompt).toContain("NovaChat");
    expect(prompt).toContain("Priy Mavani");
    expect(prompt).toMatch(/never refer to yourself as chatgpt/i);
    expect(prompt).toMatch(/do not mention underlying model names, api providers/i);
    expect(prompt).toMatch(/only if the user explicitly asks/i);

    const ctx = buildContext({
      messages: [{ id: "m1", role: "user", content: "Who are you?" }],
      config: testAiConfig,
    });
    expect(ctx.instructions).toBe(prompt);
  });

  it("passes NovaChat system prompt to AI provider in guest, authenticated, and edit/regenerate turns", async () => {
    const capturedInstructions = [];
    const mockCreateStream = vi.fn().mockImplementation(async ({ instructions }) => {
      capturedInstructions.push(instructions);
      return {
        stream: (async function* () {
          yield { type: "response.output_text.delta", delta: "I'm NovaChat." };
          yield { type: "completed", responseId: "r_id" };
        })(),
        rateLimitHeaders: null,
      };
    });

    const consumeMock = async function* (envelope) {
      for await (const ev of envelope.stream) {
        if (ev.type === "response.output_text.delta") {
          yield { type: "text.delta", text: ev.delta };
        } else if (ev.type === "completed") {
          yield { type: "completed", responseId: ev.responseId };
        }
      }
    };

    // 1. Guest chat turn
    const { session: guestSession } = await createGuestSession(testGuestConfig);
    const guestTurn = await startGuestChatTurn(
      {
        guestSession,
        payload: {
          conversationId: null,
          message: { content: "What is your name?" },
          requestId: "id_guest_1",
        },
      },
      {
        config: testAiConfig,
        guestConfig: testGuestConfig,
        createStream: mockCreateStream,
        consumeStream: consumeMock,
      }
    );
    for await (const _e of guestTurn.streamEvents()) {}

    // 2. Authenticated chat turn
    const { user } = await registerUser({
      name: "Priy",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });
    const authTurn = await startAuthenticatedChatTurn(
      {
        userId: user.id,
        payload: {
          conversationId: null,
          message: { content: "Who developed you?" },
          requestId: "id_auth_1",
        },
      },
      {
        config: testAiConfig,
        createStream: mockCreateStream,
        consumeStream: consumeMock,
      }
    );
    for await (const _e of authTurn.streamEvents()) {}

    // 3. Edited / regenerated follow-up turn via startLockedAssistantStream
    const conv = await createConversation(user.id, { title: "Existing" });
    const userMsg = await createMessageWithSequence({
      ownerType: "user",
      userId: user.id,
      conversationId: conv.id,
      role: "user",
      content: [{ type: "text", text: "Introduce yourself." }],
    });
    const regenTurn = await startLockedAssistantStream({
      ownerType: "user",
      userId: user.id,
      conversation: { _id: conv.id, title: conv.title },
      userMessage: userMsg,
      requestId: "id_regen_1",
      lockRequestId: "lock_regen_1",
      config: testAiConfig,
      createStream: mockCreateStream,
      consumeStream: consumeMock,
    });
    for await (const _e of regenTurn.streamEvents()) {}

    expect(capturedInstructions).toHaveLength(3);
    expect(capturedInstructions[0]).toBe(getSystemPrompt());
    for (const instructions of capturedInstructions) {
      expect(instructions.startsWith(getSystemPrompt())).toBe(true);
      expect(instructions).toContain("NovaChat");
      expect(instructions).toContain("Priy Mavani");
    }

    // Ensure guest conversation exists and wasn't polluted
    const guestConv = await getOrCreateGuestConversation(guestSession);
    expect(guestConv).toBeTruthy();
  });
});

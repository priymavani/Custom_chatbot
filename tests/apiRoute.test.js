// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Conversation from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Message from "@/models/Message";
import * as groqService from "@/services/ai/groq.service";
import { registerUser } from "@/services/auth/auth.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import { resetRateLimiter } from "@/utils/rateLimiter";
import {
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/testDb";

let activeCookieToken = null;
let activeGuestToken = null;

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) => {
      if (name === "novachat_session" && activeCookieToken) {
        return { value: activeCookieToken };
      }
      if (name === "novachat_guest_session" && activeGuestToken) {
        return { value: activeGuestToken };
      }
      return undefined;
    },
  }),
}));

import { POST } from "@/app/api/chat/route";
import { GET as GET_CONVERSATIONS } from "@/app/api/conversations/route";
import { POST as POST_REGENERATE } from "@/app/api/conversations/[id]/messages/[messageId]/regenerate/route";
import { POST as POST_MIGRATE } from "@/app/api/guest/migrate/route";

function makeRequest(url, method, body, headers = {}) {
  return new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      host: "localhost:3000",
      origin: "http://localhost:3000",
      ...headers,
    },
    ...(body !== undefined
      ? { body: typeof body === "string" ? body : JSON.stringify(body) }
      : {}),
  });
}

function extractSetCookieValue(response, cookieName) {
  const header = response.headers.get("set-cookie") || "";
  const match = header.match(new RegExp(`${cookieName}=([^;]+)`));
  return match ? match[1] : null;
}

describe("POST /api/chat & Protected Routes (Phase 2.1 Dual Mode)", () => {
  const originalEnv = { ...process.env };
  let testMongoUri = null;

  beforeAll(async () => {
    testMongoUri = await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    resetRateLimiter();
    activeCookieToken = null;
    activeGuestToken = null;
    process.env.MONGODB_URI = testMongoUri;
    process.env.GROQ_API_KEY = "gsk_test_key";
    process.env.GROQ_MODEL = "openai/gpt-oss-20b";
    process.env.AI_MAX_OUTPUT_TOKENS = "2048";
    process.env.AI_CONTEXT_TOKEN_BUDGET = "6000";
    process.env.AI_REASONING_EFFORT = "low";
    process.env.BCRYPT_SALT_ROUNDS = "4";
    process.env.GUEST_CHAT_ENABLED = "true";
    process.env.GUEST_MAX_REQUESTS = "2";

    const registered = await registerUser({
      name: "Priy Mavani",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });
    activeCookieToken = registered.token;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("keeps private conversation and migration APIs protected with 401 for guests", async () => {
    activeCookieToken = null;

    const convRes = await GET_CONVERSATIONS(
      new Request("http://localhost:3000/api/conversations")
    );
    expect(convRes.status).toBe(401);

    const migRes = await POST_MIGRATE(
      makeRequest("http://localhost:3000/api/guest/migrate", "POST", {})
    );
    expect(migRes.status).toBe(401);
  });

  it("rejects guest chat with 401 GUEST_CHAT_DISABLED when GUEST_CHAT_ENABLED=false", async () => {
    activeCookieToken = null;
    process.env.GUEST_CHAT_ENABLED = "false";

    const res = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: null,
        message: { content: "Hello" },
        requestId: "req_disabled",
      })
    );
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error.code).toBe(ERROR_CODES.GUEST_CHAT_DISABLED);
    expect(json.requiresAuthentication).toBe(true);
  });

  it("allows 2 guest requests, emits auth.required after 2nd, and blocks 3rd without calling Groq", async () => {
    activeCookieToken = null;

    const streamSpy = vi
      .spyOn(groqService, "createGroqResponseStream")
      .mockImplementation(async ({ input }) => ({
        stream: (async function* () {
          const reply =
            input.length === 1
              ? "Hello Priy!"
              : "Your name is Priy.";
          yield { type: "response.output_text.delta", delta: reply };
          yield {
            type: "response.completed",
            response: {
              id: "resp_g",
              output_text: reply,
              usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
            },
          };
        })(),
        rateLimitHeaders: null,
      }));

    // 1st guest request
    const res1 = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: null,
        message: { content: "My name is Priy." },
        requestId: "g_req_1",
      })
    );
    expect(res1.status).toBe(200);
    activeGuestToken = extractSetCookieValue(res1, "novachat_guest_session");
    expect(activeGuestToken).toBeTruthy();

    const text1 = await res1.text();
    expect(text1).toContain("event: conversation.created");
    expect(text1).toContain("Hello Priy!");
    expect(text1).toContain('"remainingRequests":1');
    expect(text1).not.toContain("event: auth.required");

    const guestConv = await Conversation.findOne({ ownerType: "guest" });
    expect(guestConv).toBeTruthy();

    // 2nd guest request retains context and triggers auth.required after message.completed
    const res2 = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: String(guestConv._id),
        message: { content: "What is my name?" },
        requestId: "g_req_2",
      })
    );
    expect(res2.status).toBe(200);
    const text2 = await res2.text();
    expect(text2).toContain("Your name is Priy.");
    expect(text2).toContain('"remainingRequests":0');
    expect(text2).toContain("event: auth.required");
    expect(text2.indexOf("event: message.completed")).toBeLessThan(
      text2.indexOf("event: auth.required")
    );

    // 3rd guest request is blocked immediately without calling Groq
    const res3 = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: String(guestConv._id),
        message: { content: "Third message" },
        requestId: "g_req_3",
      })
    );
    expect(res3.status).toBe(403);
    const json3 = await res3.json();
    expect(json3.error.code).toBe(ERROR_CODES.GUEST_LIMIT_REACHED);
    expect(json3.requiresAuthentication).toBe(true);

    // Regeneration cannot bypass guest quota either
    const lastAssistant = await Message.findOne({
      conversationId: guestConv._id,
      role: "assistant",
    }).sort({ sequence: -1 });
    const regenRes = await POST_REGENERATE(
      makeRequest(
        `http://localhost:3000/api/conversations/${guestConv._id}/messages/${lastAssistant._id}/regenerate`,
        "POST",
        { requestId: "g_regen_bypass" }
      ),
      {
        params: Promise.resolve({
          id: String(guestConv._id),
          messageId: String(lastAssistant._id),
        }),
      }
    );
    expect(regenRes.status).toBe(403);
    const regenJson = await regenRes.json();
    expect(regenJson.error.code).toBe(ERROR_CODES.GUEST_LIMIT_REACHED);

    expect(streamSpy).toHaveBeenCalledTimes(2);
    expect(await GuestSession.countDocuments()).toBe(1);
  });

  it("returns 403 on cross-origin CSRF attempt and 400 for invalid payload", async () => {
    const csrfRes = await POST(
      makeRequest(
        "http://localhost:3000/api/chat",
        "POST",
        {
          conversationId: null,
          message: { content: "Hello" },
          requestId: "req_csrf",
        },
        { origin: "https://evil.example.com" }
      )
    );
    expect(csrfRes.status).toBe(403);

    const invalidJsonRes = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", "{invalid-json")
    );
    expect(invalidJsonRes.status).toBe(400);
  });

  it("returns 401 on invalid Groq API key and forwards Retry-After on 429", async () => {
    vi.spyOn(groqService, "createGroqResponseStream").mockRejectedValueOnce(
      new AppError(
        ERROR_CODES.INVALID_API_KEY,
        "Groq API authentication failed.",
        { status: 401, retryable: false }
      )
    );

    const res401 = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: null,
        message: { content: "Hello" },
        requestId: "req_bad_key",
      })
    );
    expect(res401.status).toBe(401);

    vi.spyOn(groqService, "createGroqResponseStream").mockRejectedValueOnce(
      new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Groq rate limit exceeded.",
        { status: 429, retryable: true, retryAfterSeconds: 12 }
      )
    );

    const res429 = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: null,
        message: { content: "Hello" },
        requestId: "req_429",
      })
    );
    expect(res429.status).toBe(429);
    expect(res429.headers.get("Retry-After")).toBe("12");
  });

  it("persists authenticated conversation and messages in MongoDB while streaming SSE events", async () => {
    async function* mockGroqStream() {
      yield { type: "response.output_text.delta", delta: "Hello Priy!" };
      yield {
        type: "response.completed",
        response: {
          id: "resp_123",
          output_text: "Hello Priy!",
          usage: { input_tokens: 15, output_tokens: 3, total_tokens: 18 },
        },
      };
    }

    vi.spyOn(groqService, "createGroqResponseStream").mockResolvedValue({
      stream: mockGroqStream(),
      rateLimitHeaders: {
        "x-ratelimit-remaining-requests": "28",
      },
    });

    const res = await POST(
      makeRequest("http://localhost:3000/api/chat", "POST", {
        conversationId: null,
        message: { content: [{ type: "text", text: "My name is Priy." }] },
        requestId: "req_ok_1",
      })
    );

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Hello Priy!");

    const convs = await Conversation.find({ ownerType: "user" });
    expect(convs).toHaveLength(1);
    const msgs = await Message.find({ conversationId: convs[0]._id }).sort({ sequence: 1 });
    expect(msgs).toHaveLength(2);
    expect(msgs[1].status).toBe("completed");
  });
});

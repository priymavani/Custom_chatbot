// @vitest-environment node
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";
import { SSE_EVENTS } from "@/lib/stream";
import Conversation from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Memory from "@/models/Memory";
import Session from "@/models/Session";
import User from "@/models/User";
import { buildContext } from "@/services/context/contextBuilder";
import { createConversation, deleteConversation, listConversations } from "@/services/conversation/conversation.service";
import { createSession, hashSessionToken } from "@/services/auth/session.service";
import { startAuthenticatedChatTurn, startGuestChatTurn } from "@/services/ai/orchestrator";
import { upsertUserMemory, updateUserMemorySettings } from "@/services/memory/memory.service";

const { cookieStoreMock } = vi.hoisted(() => ({
  cookieStoreMock: { value: null },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) =>
      name === "novachat_session" && cookieStoreMock.value
        ? { value: cookieStoreMock.value }
        : undefined,
    set: () => {},
  }),
}));

import * as memoriesRoute from "@/app/api/memories/route";
import * as memoryIdRoute from "@/app/api/memories/[id]/route";
import * as memorySettingsRoute from "@/app/api/memories/settings/route";

let mongoServer;

const testAiConfig = {
  providerName: "Groq",
  modelDisplayName: "GPT-OSS 20B",
  apiKey: "gsk_test_mock_key",
  model: "openai/gpt-oss-20b",
  baseURL: "https://api.groq.com/openai/v1",
  reasoningEffort: "low",
  maxOutputTokens: 1024,
  contextTokenBudget: 6000,
  requestLimits: {
    maxMessageLength: 16000,
    maxMessages: 100,
    maxRequestBytes: 256 * 1024,
    maxPreStreamRetries: 0,
    maxRetryAfterSeconds: 5,
  },
  rateLimit: { windowMs: 60000, maxRequests: 60 },
};

const testSearchConfig = {
  provider: "SerpAPI",
  apiKey: "",
  hasApiKey: false,
  endpoint: "https://serpapi.com/search.json",
  webSearchEnabled: false,
  imageSearchEnabled: false,
  guestWebSearchEnabled: false,
  guestImageSearchEnabled: false,
  maxSearchResults: 5,
  maxImageResults: 4,
  searchCacheTtlMinutes: 60,
  imageCacheTtlMinutes: 1440,
  monthlyLimit: 250,
  defaultHl: "en",
  defaultGl: "in",
  serpTimeoutMs: 5000,
};

async function collectSse(streamEventsGen) {
  const events = [];
  for await (const ev of streamEventsGen()) {
    events.push(ev);
  }
  return events;
}

describe("Phase 4 Cross-Conversation Memory, Orchestrator, Temporary Chat & APIs", () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongoServer.getUri();
    await connectToDatabase();
  });

  beforeEach(async () => {
    cookieStoreMock.value = null;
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

  it("remembers user identity/preferences across completely separate conversations and supports disabling/re-enabling", async () => {
    const user = await User.create({
      name: "Priy Mavani",
      email: "crosschat@example.com",
      passwordHash: "hash",
    });
    const userId = String(user._id);

    const capturedPrompts = [];
    const createStream = vi.fn(async ({ instructions }) => {
      capturedPrompts.push(instructions);
      return { round: capturedPrompts.length };
    });
    const consumeStream = vi.fn(async function* () {
      yield { type: "text.delta", text: "I'll keep that in mind." };
      yield { type: "completed" };
    });

    // Conversation 1: automatic extraction persists name & programming preference
    const turn1 = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          message: { content: "My name is Priy and I prefer JavaScript." },
          requestId: "cross_1",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
        runMemoryExtractor: async () => ({
          operations: [
            {
              action: "upsert",
              category: "identity",
              key: "identity.preferred_name",
              value: "Priy",
              description: "Your preferred name is Priy.",
              importance: 0.95,
            },
            {
              action: "upsert",
              category: "preferences",
              key: "preferences.programming_language",
              value: "JavaScript",
              description: "You prefer JavaScript.",
              importance: 0.9,
            },
          ],
        }),
      }
    );

    const events1 = await collectSse(turn1.streamEvents);
    expect(events1.filter((e) => e.event === SSE_EVENTS.MEMORY_SAVED)).toHaveLength(2);

    // Conversation 2 (completely new conversation): receives saved memories in context & emits memory.used
    const turn2 = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          message: { content: "What is my name?" },
          requestId: "cross_2",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
        runMemoryExtractor: async () => ({ operations: [] }),
      }
    );

    const events2 = await collectSse(turn2.streamEvents);
    expect(turn2.conversation.id).not.toBe(turn1.conversation.id);
    expect(events2.some((e) => e.event === SSE_EVENTS.MEMORY_USED)).toBe(true);
    expect(capturedPrompts[1]).toContain("Your preferred name is Priy.");
    expect(capturedPrompts[1]).toContain("You prefer JavaScript.");

    // Disable saved memory -> must NOT delete memories, and Conversation 3 receives NO memory context
    await updateUserMemorySettings(userId, { memoryEnabled: false });
    expect(await Memory.countDocuments({ userId, status: "active" })).toBe(2);

    const turn3 = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          message: { content: "What is my name?" },
          requestId: "cross_3",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
      }
    );
    const events3 = await collectSse(turn3.streamEvents);
    expect(events3.some((e) => e.event === SSE_EVENTS.MEMORY_USED)).toBe(false);
    expect(capturedPrompts[2]).not.toContain("Your preferred name is Priy.");

    // Re-enable memory -> retained memories immediately available again
    await updateUserMemorySettings(userId, { memoryEnabled: true });
    const turn4 = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          message: { content: "Which programming language do I prefer?" },
          requestId: "cross_4",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
      }
    );
    await collectSse(turn4.streamEvents);
    expect(capturedPrompts[3]).toContain("You prefer JavaScript.");
  });

  it("supports Temporary Chat isolation (no memory reads/writes, excluded from saved history) and guest restriction", async () => {
    const user = await User.create({
      name: "Priy",
      email: "tempchat@example.com",
      passwordHash: "hash",
    });
    const userId = String(user._id);

    await upsertUserMemory(userId, {
      category: "identity",
      key: "identity.preferred_name",
      value: "Priy",
      description: "Your preferred name is Priy.",
    });

    let seenInstructions = "";
    let seenTools = [];
    const createStream = vi.fn(async ({ instructions, tools }) => {
      seenInstructions = instructions;
      seenTools = tools || [];
      return {};
    });
    const consumeStream = vi.fn(async function* () {
      yield { type: "text.delta", text: "Temporary chat active." };
      yield { type: "completed" };
    });
    const extractorSpy = vi.fn(async () => ({
      operations: [
        {
          action: "upsert",
          category: "preferences",
          key: "preferences.editor",
          value: "Vim",
          description: "Prefers Vim.",
          importance: 0.8,
        },
      ],
    }));

    const tempTurn = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          isTemporary: true,
          message: { content: "Remember I use Vim." },
          requestId: "temp_turn_1",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
        runMemoryExtractor: extractorSpy,
      }
    );

    const events = await collectSse(tempTurn.streamEvents);
    expect(tempTurn.conversation.isTemporary).toBe(true);
    expect(seenInstructions).not.toContain("Your preferred name is Priy.");
    expect(seenInstructions).toContain("Temporary Chat Policy");
    expect(seenTools).toHaveLength(0);
    expect(extractorSpy).not.toHaveBeenCalled();
    expect(events.some((e) => e.event === SSE_EVENTS.MEMORY_USED)).toBe(false);
    expect(events.some((e) => e.event === SSE_EVENTS.MEMORY_SAVED)).toBe(false);

    // Must not appear in normal saved conversation history
    const savedList = await listConversations(userId, {});
    expect(savedList.conversations).toHaveLength(0);

    // Guest must never get persistent memory tools or cross-chat memory
    const guestSession = await GuestSession.create({
      tokenHash: "guest_hash_mem_test",
      requestsUsed: 0,
      completedResponses: 0,
      expiresAt: new Date(Date.now() + 86400000),
    });
    const guestTurn = await startGuestChatTurn(
      {
        guestSession,
        payload: {
          conversationId: null,
          message: { content: "Remember my favorite color is blue." },
          requestId: "g_mem_1",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
      }
    );
    await collectSse(guestTurn.streamEvents);
    expect(seenTools).toHaveLength(0);
    expect(await Memory.countDocuments({})).toBe(1); // Only the pre-seeded user's memory
  });

  it("executes explicit memory tools (save_memory, delete_memory), respects context budget, and keeps conversation deletion separate", async () => {
    const user = await User.create({
      name: "Priy",
      email: "memtools@example.com",
      passwordHash: "hash",
    });
    const userId = String(user._id);

    let round = 0;
    const createStream = vi.fn(async () => ({ round: ++round }));
    const consumeStream = vi.fn(async function* (env) {
      if (env.round === 1) {
        yield {
          type: "tool_call",
          toolCall: {
            call_id: "mc_1",
            name: "save_memory",
            arguments: JSON.stringify({
              category: "preferences",
              key: "preferences.programming_language",
              value: "Go",
              description: "You prefer Go.",
            }),
          },
        };
      } else {
        yield { type: "text.delta", text: "Saved that you prefer Go." };
        yield { type: "completed" };
      }
    });

    const turn = await startAuthenticatedChatTurn(
      {
        userId,
        payload: {
          conversationId: null,
          message: { content: "Remember that I prefer Go." },
          requestId: "mem_tool_turn_1",
        },
      },
      {
        config: testAiConfig,
        searchConfig: testSearchConfig,
        createStream,
        consumeStream,
        runMemoryExtractor: async () => ({ operations: [] }),
      }
    );

    const events = await collectSse(turn.streamEvents);
    expect(events.some((e) => e.event === SSE_EVENTS.MEMORY_SAVED)).toBe(true);

    // Deleting the conversation must NOT delete independently saved memories
    await deleteConversation(userId, turn.conversation.id);
    expect(await Conversation.countDocuments({ userId })).toBe(0);
    expect(await Memory.countDocuments({ userId, status: "active" })).toBe(1);

    // Context builder enforces token budget and drops memory context before breaking current message
    const hugeUserMsg = "hello ".repeat(100).trim();
    const ctx = buildContext({
      messages: [{ role: "user", content: hugeUserMsg }],
      config: { ...testAiConfig, contextTokenBudget: 2000, maxOutputTokens: 1024 },
      memoryContext: "Should fit only if budget permits " + "x".repeat(4000),
    });
    expect(ctx.stats.memoryTokens).toBe(0);
    expect(ctx.input[0].content).toBe(hugeUserMsg);
  });

  it("enforces authentication, CSRF origin, strict user ownership isolation (IDOR), and deletion confirmation on Memory APIs", async () => {
    const userA = await User.create({
      name: "User A",
      email: "usera@example.com",
      passwordHash: "hash",
    });
    const userB = await User.create({
      name: "User B",
      email: "userb@example.com",
      passwordHash: "hash",
    });

    const sessionA = await createSession(userA._id);
    cookieStoreMock.value = sessionA.token;

    // Create memory as User A
    const postRes = await memoriesRoute.POST(
      new Request("http://localhost:3000/api/memories", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          category: "skills",
          key: "skills.nextjs",
          value: "Next.js App Router",
          description: "Experienced with Next.js App Router.",
        }),
      })
    );
    expect(postRes.status).toBe(201);
    const createdJson = await postRes.json();
    const memoryId = createdJson.memory.id;

    // Unconfirmed DELETE all must fail cleanly
    const unconfirmedDel = await memoriesRoute.DELETE(
      new Request("http://localhost:3000/api/memories", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      })
    );
    expect(unconfirmedDel.status).toBe(400);

    // Switch session to User B and verify User B cannot read/update/delete User A's memory
    await Session.create({
      userId: userB._id,
      tokenHash: hashSessionToken("token_user_b"),
      expiresAt: new Date(Date.now() + 86400000),
    });
    cookieStoreMock.value = "token_user_b";

    const idorGet = await memoryIdRoute.GET(
      new Request(`http://localhost:3000/api/memories/${memoryId}`),
      { params: Promise.resolve({ id: memoryId }) }
    );
    expect(idorGet.status).toBe(404);

    const idorDelete = await memoryIdRoute.DELETE(
      new Request(`http://localhost:3000/api/memories/${memoryId}`, {
        method: "DELETE",
        headers: { origin: "http://localhost:3000" },
      }),
      { params: Promise.resolve({ id: memoryId }) }
    );
    expect(idorDelete.status).toBe(404);

    // User B settings endpoint updates only User B
    const settingsRes = await memorySettingsRoute.PATCH(
      new Request("http://localhost:3000/api/memories/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ memoryEnabled: false }),
      })
    );
    expect(settingsRes.status).toBe(200);
    const settingsJson = await settingsRes.json();
    expect(settingsJson.settings.memoryEnabled).toBe(false);

    // Unauthenticated request fails with 401
    cookieStoreMock.value = null;
    const unauthGet = await memoriesRoute.GET(
      new Request("http://localhost:3000/api/memories")
    );
    expect(unauthGet.status).toBe(401);
  });
});

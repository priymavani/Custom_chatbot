// @vitest-environment node
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connectToDatabase, disconnectFromDatabase } from "@/lib/mongodb";
import { SSE_EVENTS } from "@/lib/stream";
import ExecutionTrace from "@/models/ExecutionTrace";
import Session from "@/models/Session";
import User from "@/models/User";
import { createSession, hashSessionToken } from "@/services/auth/session.service";
import { startAuthenticatedChatTurn } from "@/services/ai/orchestrator";
import { recordExecutionTrace } from "@/services/inspector/inspector.service";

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

import * as inspectorListRoute from "@/app/api/inspector/requests/route";
import * as inspectorDetailRoute from "@/app/api/inspector/requests/[requestId]/route";
import * as contextIndexesRoute from "@/app/api/context/indexes/route";

let mongoServer;

const testAiConfig = {
  providerName: "Groq",
  modelDisplayName: "GPT-OSS 20B",
  apiKey: "gsk_test_mock",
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
};

const testSearchConfig = {
  provider: "SerpAPI",
  apiKey: "",
  hasApiKey: false,
  webSearchEnabled: false,
  imageSearchEnabled: false,
  guestWebSearchEnabled: false,
  guestImageSearchEnabled: false,
};

describe("Phase 5 AI Inspector Telemetry, Security & SSE Events", () => {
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

  it("emits context.prepared & inspector.completed SSE events, saves metadata-only ExecutionTrace, and skips temporary chats", async () => {
    const user = await User.create({
      name: "Priy",
      email: "inspector@example.com",
      passwordHash: "hash",
    });

    const createStream = vi.fn(async () => ({}));
    const consumeStream = vi.fn(async function* () {
      yield { type: "text.delta", text: "Inspector tested." };
      yield {
        type: "usage",
        usage: { inputTokens: 140, outputTokens: 20, totalTokens: 160 },
      };
      yield { type: "completed" };
    });

    const turn = await startAuthenticatedChatTurn(
      {
        userId: String(user._id),
        payload: {
          conversationId: null,
          message: { content: "Hello NovaChat" },
          requestId: "insp_req_1",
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

    const events = [];
    for await (const ev of turn.streamEvents()) {
      events.push(ev);
    }

    const prepEv = events.find((e) => e.event === SSE_EVENTS.CONTEXT_PREPARED);
    const inspEv = events.find((e) => e.event === SSE_EVENTS.INSPECTOR_COMPLETED);
    expect(prepEv.data.estimatedInputTokens).toBeGreaterThan(0);
    expect(inspEv.data.trace.tokens.actualTotalTokens).toBe(160);
    expect(inspEv.data.trace.timings.totalMs).toBeGreaterThanOrEqual(0);

    const traceDoc = await ExecutionTrace.findOne({ requestId: "insp_req_1" }).lean();
    expect(traceDoc).toBeTruthy();
    // Ensure raw message/system prompt is NOT stored in ExecutionTrace
    expect(JSON.stringify(traceDoc)).not.toContain("Hello NovaChat");
    expect(JSON.stringify(traceDoc)).not.toContain("Priy Mavani");

    // Temporary chat must NOT persist ExecutionTrace
    const tempResult = await recordExecutionTrace({
      userId: String(user._id),
      isTemporary: true,
      requestId: "temp_trace_ignored",
    });
    expect(tempResult).toBeNull();
    expect(await ExecutionTrace.findOne({ requestId: "temp_trace_ignored" })).toBeNull();
  });

  it("enforces authentication, user ownership isolation, and CSRF confirmation on Inspector & Context Index routes", async () => {
    const userA = await User.create({
      name: "User A",
      email: "insp_a@example.com",
      passwordHash: "hash",
    });
    const userB = await User.create({
      name: "User B",
      email: "insp_b@example.com",
      passwordHash: "hash",
    });

    await recordExecutionTrace({
      userId: String(userA._id),
      requestId: "trace_user_a",
      tokens: { actualTotalTokens: 200 },
    });

    // Unauthenticated rejected
    const unauth = await inspectorListRoute.GET(
      new Request("http://localhost:3000/api/inspector/requests")
    );
    expect(unauth.status).toBe(401);

    // Authenticated as User A sees trace
    const sessionA = await createSession(userA._id);
    cookieStoreMock.value = sessionA.token;

    const listRes = await inspectorListRoute.GET(
      new Request("http://localhost:3000/api/inspector/requests")
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.traces).toHaveLength(1);
    expect(listJson.traces[0].requestId).toBe("trace_user_a");

    // User B cannot access User A's trace
    await Session.create({
      userId: userB._id,
      tokenHash: hashSessionToken("tok_b"),
      expiresAt: new Date(Date.now() + 86400000),
    });
    cookieStoreMock.value = "tok_b";

    const idorRes = await inspectorDetailRoute.GET(
      new Request("http://localhost:3000/api/inspector/requests/trace_user_a"),
      { params: Promise.resolve({ requestId: "trace_user_a" }) }
    );
    expect(idorRes.status).toBe(404);

    // Context index delete requires confirm: true
    const badClear = await contextIndexesRoute.DELETE(
      new Request("http://localhost:3000/api/context/indexes", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      })
    );
    expect(badClear.status).toBe(400);

    const goodClear = await contextIndexesRoute.DELETE(
      new Request("http://localhost:3000/api/context/indexes", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ confirm: true }),
      })
    );
    expect(goodClear.status).toBe(200);
  });
});

// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Conversation from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Message from "@/models/Message";
import { startGuestChatTurn } from "@/services/ai/orchestrator";
import { registerUser } from "@/services/auth/auth.service";
import { listConversations } from "@/services/conversation/conversation.service";
import {
  deleteGuestConversation,
  getGuestConversationWithMessages,
  getOrCreateGuestConversation,
} from "@/services/guest/guestChat.service";
import { migrateGuestConversationToUser } from "@/services/guest/guestMigration.service";
import {
  cleanupExpiredGuestData,
  createGuestSession,
  hashGuestToken,
  reserveGuestRequest,
  resolveGuestSessionFromToken,
} from "@/services/guest/guestSession.service";
import { ERROR_CODES } from "@/utils/errorHandler";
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

describe("Guest Sessions, Quota, Context, Migration & Cleanup", () => {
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

  it("hashes guest tokens, rejects expired sessions, and prevents concurrent quota bypass", async () => {
    const { token, session } = await createGuestSession(testGuestConfig);
    expect(session.tokenHash).toBe(hashGuestToken(token));
    expect(session.tokenHash).not.toBe(token);

    // 3 simultaneous reservation calls for maxRequests=2 must only allow 2
    const results = await Promise.allSettled([
      reserveGuestRequest(session._id, testGuestConfig),
      reserveGuestRequest(session._id, testGuestConfig),
      reserveGuestRequest(session._id, testGuestConfig),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.code).toBe(ERROR_CODES.GUEST_LIMIT_REACHED);

    // Expiration check works explicitly without relying on MongoDB TTL background job
    const { token: expToken, session: expSession } = await createGuestSession(testGuestConfig);
    await GuestSession.updateOne(
      { _id: expSession._id },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    const resolved = await resolveGuestSessionFromToken(expToken, testGuestConfig);
    expect(resolved.status).toBe("expired");
  });

  it("does not consume extra quota on duplicate requestId or reset quota on delete", async () => {
    const { session } = await createGuestSession(testGuestConfig);

    const createStreamSpy = vi.fn().mockResolvedValue({ stream: {}, rateLimitHeaders: null });
    async function* mockEvents() {
      yield { type: "text.delta", text: "First reply" };
      yield { type: "completed", responseId: "r1" };
    }

    const turn1 = await startGuestChatTurn(
      {
        guestSession: session,
        payload: {
          conversationId: null,
          message: { content: "Hello" },
          requestId: "dup_req_1",
        },
      },
      {
        config: testAiConfig,
        guestConfig: testGuestConfig,
        createStream: createStreamSpy,
        consumeStream: mockEvents,
      }
    );
    for await (const _e of turn1.streamEvents()) {
      // finish turn
    }

    const updatedSession = await GuestSession.findById(session._id);
    expect(updatedSession.requestsUsed).toBe(1);

    // Duplicate requestId replays without calling Groq or incrementing requestsUsed
    const replay = await startGuestChatTurn(
      {
        guestSession: updatedSession,
        payload: {
          conversationId: String(updatedSession.conversationId),
          message: { content: "Hello" },
          requestId: "dup_req_1",
        },
      },
      {
        config: testAiConfig,
        guestConfig: testGuestConfig,
        createStream: createStreamSpy,
        consumeStream: mockEvents,
      }
    );
    for await (const _e of replay.streamEvents()) {
      // finish replay
    }

    expect(createStreamSpy).toHaveBeenCalledTimes(1);
    const afterReplay = await GuestSession.findById(session._id);
    expect(afterReplay.requestsUsed).toBe(1);

    // Deleting guest conversation must NOT reset requestsUsed
    await deleteGuestConversation(afterReplay);
    const afterDelete = await GuestSession.findById(session._id);
    expect(afterDelete.conversationId).toBeNull();
    expect(afterDelete.requestsUsed).toBe(1);
  });

  it("isolates guest conversations from other guests and registered users", async () => {
    const guest1 = await createGuestSession(testGuestConfig);
    const guest2 = await createGuestSession(testGuestConfig);
    const user = await registerUser({
      name: "Priy",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });

    const conv1 = await getOrCreateGuestConversation(guest1.session, { title: "Guest 1" });

    // Guest 2 cannot pass Guest 1's conversationId
    await expect(
      getOrCreateGuestConversation(guest2.session, {
        requestedConversationId: String(conv1._id),
      })
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND, status: 404 });

    // Registered user's conversation list must never contain guest conversations
    const userList = await listConversations(user.user.id);
    expect(userList.conversations).toHaveLength(0);
  });

  it("migrates guest conversation cleanly, preserves IDs/order, blocks re-claiming, and survives cleanup", async () => {
    const { token: guestToken, session } = await createGuestSession(testGuestConfig);

    async function* mockTurn(reply) {
      yield { type: "text.delta", text: reply };
      yield { type: "completed", responseId: "r_mig" };
    }

    const t1 = await startGuestChatTurn(
      {
        guestSession: session,
        payload: {
          conversationId: null,
          message: { content: "My name is Priy." },
          requestId: "mig_r1",
        },
      },
      {
        config: testAiConfig,
        guestConfig: testGuestConfig,
        createStream: async () => ({ stream: {} }),
        consumeStream: () => mockTurn("Hello Priy!"),
      }
    );
    for await (const _e of t1.streamEvents()) {}

    const guestConvId = t1.conversation.id;
    const preMigration = await getGuestConversationWithMessages(
      await GuestSession.findById(session._id)
    );
    expect(preMigration.messages).toHaveLength(2);
    const originalMsgIds = preMigration.messages.map((m) => m.id);

    const userA = await registerUser({
      name: "Priy",
      email: "priya@example.com",
      password: "password123",
      confirmPassword: "password123",
    });
    const userB = await registerUser({
      name: "Other User",
      email: "other@example.com",
      password: "password123",
      confirmPassword: "password123",
    });

    const migRes = await migrateGuestConversationToUser({
      userId: userA.user.id,
      guestToken,
    });
    expect(migRes.migrated).toBe(true);
    expect(migRes.conversation.id).toBe(guestConvId);
    expect(migRes.conversation.ownerType).toBe("user");

    // Repeated migration by same user is idempotent
    const repeatRes = await migrateGuestConversationToUser({
      userId: userA.user.id,
      guestToken,
    });
    expect(repeatRes.alreadyMigrated).toBe(true);
    expect(await Message.countDocuments({ conversationId: guestConvId })).toBe(2);

    // Another user cannot claim already migrated conversation
    await expect(
      migrateGuestConversationToUser({ userId: userB.user.id, guestToken })
    ).rejects.toMatchObject({ code: ERROR_CODES.GUEST_MIGRATION_CONFLICT, status: 409 });

    // Message IDs, sequence, and guestExpiresAt removal verified
    const migratedMsgs = await Message.find({ conversationId: guestConvId }).sort({ sequence: 1 });
    expect(migratedMsgs.map((m) => String(m._id))).toEqual(originalMsgIds);
    expect(migratedMsgs.every((m) => m.ownerType === "user" && m.guestExpiresAt === null)).toBe(
      true
    );

    const migratedConvDoc = await Conversation.findById(guestConvId);
    expect(migratedConvDoc.guestExpiresAt).toBeNull();
    expect(migratedConvDoc.guestSessionId).toBeNull();

    // Create another expired guest conversation and verify cleanup deletes ONLY un-migrated expired data
    const expiredGuest = await createGuestSession(testGuestConfig);
    const expConv = await getOrCreateGuestConversation(expiredGuest.session, {
      title: "Expired Guest",
    });
    await Conversation.updateOne(
      { _id: expConv._id },
      { $set: { guestExpiresAt: new Date(Date.now() - 1000) } }
    );
    await GuestSession.updateOne(
      { _id: expiredGuest.session._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );

    const cleanup = await cleanupExpiredGuestData();
    expect(cleanup.deletedConversations).toBe(1);
    expect(await Conversation.findById(expConv._id)).toBeNull();
    // Migrated user conversation must still exist!
    expect(await Conversation.findById(guestConvId)).not.toBeNull();
    expect(await Message.countDocuments({ conversationId: guestConvId })).toBe(2);
  });
});

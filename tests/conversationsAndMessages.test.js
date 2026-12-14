// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectToDatabase } from "@/lib/mongodb";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import User from "@/models/User";
import {
  createConversation,
  deleteConversation,
  getConversationById,
  listConversations,
  updateConversation,
} from "@/services/conversation/conversation.service";
import {
  createMessageWithSequence,
  editUserMessageAndTruncate,
  getMessagesForContext,
  listMessages,
  prepareRegenerateTurn,
  recoverStaleStreamingMessages,
} from "@/services/message/message.service";
import { ERROR_CODES } from "@/utils/errorHandler";
import {
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/testDb";

describe("MongoDB Conversations, Messages, and Ownership Isolation", () => {
  let uri;
  let userA;
  let userB;

  beforeAll(async () => {
    uri = await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    userA = await User.create({
      name: "User A",
      email: "usera@example.com",
      passwordHash: "hashA",
    });
    userB = await User.create({
      name: "User B",
      email: "userb@example.com",
      passwordHash: "hashB",
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("reuses existing Mongoose connections across concurrent calls", async () => {
    const [conn1, conn2] = await Promise.all([
      connectToDatabase(uri),
      connectToDatabase(uri),
    ]);
    expect(conn1).toBe(conn2);
  });

  it("creates, renames, pins, archives, searches, paginates, and deletes conversations without orphans", async () => {
    const userAId = String(userA._id);
    const c1 = await createConversation(userAId, { title: "Next.js Auth" });
    const c2 = await createConversation(userAId, { title: "Groq Optimization" });
    const c3 = await createConversation(userAId, { title: "Pinned Topic" });

    await createMessageWithSequence({
      userId: userAId,
      conversationId: c2.id,
      role: "user",
      content: [{ type: "text", text: "Explain token budgeting on Groq free tier" }],
    });

    await updateConversation(userAId, c3.id, { isPinned: true });
    await updateConversation(userAId, c1.id, {
      title: "Next.js Sessions",
      isArchived: true,
    });

    // Active list excludes archived, puts pinned first
    const activeList = await listConversations(userAId, {
      archived: "false",
      page: 1,
      limit: 1,
    });
    expect(activeList.conversations).toHaveLength(1);
    expect(activeList.conversations[0].id).toBe(c3.id);
    expect(activeList.pagination.total).toBe(2);
    expect(activeList.pagination.hasMore).toBe(true);

    // Search matches message plainText as well as titles
    const searchRes = await listConversations(userAId, {
      search: "budgeting",
      archived: "false",
    });
    expect(searchRes.conversations.map((c) => c.id)).toContain(c2.id);

    // Delete removes conversation and all associated messages
    await deleteConversation(userAId, c2.id);
    expect(await Conversation.findById(c2.id)).toBeNull();
    expect(await Message.countDocuments({ conversationId: c2.id })).toBe(0);
  });

  it("enforces user-level ownership and blocks cross-user IDOR access", async () => {
    const userAId = String(userA._id);
    const userBId = String(userB._id);

    const convA = await createConversation(userAId, { title: "Private Chat" });
    await createMessageWithSequence({
      userId: userAId,
      conversationId: convA.id,
      role: "user",
      content: [{ type: "text", text: "Top secret note" }],
    });

    await expect(getConversationById(userBId, convA.id)).rejects.toMatchObject({
      code: ERROR_CODES.NOT_FOUND,
      status: 404,
    });
    await expect(
      updateConversation(userBId, convA.id, { title: "Hijacked" })
    ).rejects.toMatchObject({
      code: ERROR_CODES.NOT_FOUND,
      status: 404,
    });
    await expect(listMessages(userBId, convA.id)).rejects.toMatchObject({
      code: ERROR_CODES.NOT_FOUND,
      status: 404,
    });
    await expect(deleteConversation(userBId, convA.id)).rejects.toMatchObject({
      code: ERROR_CODES.NOT_FOUND,
      status: 404,
    });
  });

  it("edits user message (truncating subsequent turns) and regenerates without duplicating user message", async () => {
    const userAId = String(userA._id);
    const conv = await createConversation(userAId, { title: "Edit & Regen" });

    const u1 = await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "user",
      content: [{ type: "text", text: "My name is Priy." }],
    });
    const a1 = await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "assistant",
      content: [{ type: "text", text: "Hello Priy!" }],
      replyToMessageId: u1._id,
    });
    await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "user",
      content: [{ type: "text", text: "Second question" }],
    });

    // Regenerate a1 -> removes a1 and subsequent u2, leaves u1 intact once
    const precedingUser = await prepareRegenerateTurn(userAId, conv.id, String(a1._id), {
      lockRequestId: "lock_regen_1",
    });
    expect(precedingUser.id).toBe(String(u1._id));
    expect(await Message.countDocuments({ conversationId: conv.id })).toBe(1);

    // Add a new assistant reply and test editing u1
    await Conversation.updateOne({ _id: conv.id }, { $set: { activeLock: null } });
    await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "assistant",
      content: [{ type: "text", text: "Regenerated reply" }],
      replyToMessageId: u1._id,
    });

    const edited = await editUserMessageAndTruncate(
      userAId,
      conv.id,
      String(u1._id),
      "My name is Priy Mavani.",
      { lockRequestId: "lock_edit_1" }
    );
    expect(edited.content[0].text).toBe("My name is Priy Mavani.");

    const remaining = await Message.find({ conversationId: conv.id });
    expect(remaining).toHaveLength(1);
    expect(remaining[0].content[0].text).toBe("My name is Priy Mavani.");
  });

  it("recovers stale streaming messages and excludes failed messages from context", async () => {
    const userAId = String(userA._id);
    const conv = await createConversation(userAId, { title: "Recovery" });

    const u1 = await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "user",
      content: [{ type: "text", text: "Remember my name is Priy." }],
    });
    const staleEmpty = await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "assistant",
      content: [{ type: "text", text: "" }],
      status: "streaming",
      replyToMessageId: u1._id,
    });

    // Backdate updatedAt past stale threshold
    await Message.updateOne(
      { _id: staleEmpty._id },
      { $set: { updatedAt: new Date(Date.now() - 5 * 60 * 1000) } },
      { timestamps: false }
    );

    await recoverStaleStreamingMessages(userAId, conv.id);
    const recovered = await Message.findById(staleEmpty._id);
    expect(recovered.status).toBe("failed");

    await createMessageWithSequence({
      userId: userAId,
      conversationId: conv.id,
      role: "user",
      content: [{ type: "text", text: "What is my name?" }],
    });

    const contextMsgs = await getMessagesForContext(userAId, conv.id);
    expect(contextMsgs.map((m) => m.content)).toEqual([
      "Remember my name is Priy.",
      "What is my name?",
    ]);
  });
});

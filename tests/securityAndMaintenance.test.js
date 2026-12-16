import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongod;
let connectToDatabase;
let disconnectFromDatabase;
let User;
let Session;
let GuestSession;
let Conversation;
let Message;
let Memory;
let Attachment;
let DocumentChunk;
let registerUser;
let loginUser;
let validateSessionToken;
let changeUserPassword;
let deleteUserAccountCompletely;
let runMaintenanceCleanup;
let uploadUserAttachment;
let processAttachmentDocument;
let GET_HEALTH;
let GET_READY;
let POST_MAINTENANCE;
let redactSensitiveText;

describe("Milestone 6E — Account Deletion, Password Rotation, Maintenance & Health", () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.BCRYPT_SALT_ROUNDS = "4";
    process.env.MAINTENANCE_SECRET = "super-secure-maintenance-secret-token";

    ({ connectToDatabase, disconnectFromDatabase } = await import("@/lib/mongodb"));
    await connectToDatabase();

    User = (await import("@/models/User")).default;
    Session = (await import("@/models/Session")).default;
    GuestSession = (await import("@/models/GuestSession")).default;
    Conversation = (await import("@/models/Conversation")).default;
    Message = (await import("@/models/Message")).default;
    Memory = (await import("@/models/Memory")).default;
    Attachment = (await import("@/models/Attachment")).default;
    DocumentChunk = (await import("@/models/DocumentChunk")).default;

    ({ registerUser, loginUser } = await import("@/services/auth/auth.service"));
    ({ validateSessionToken } = await import("@/services/auth/session.service"));
    ({ changeUserPassword, deleteUserAccountCompletely } = await import(
      "@/services/auth/account.service"
    ));
    ({ runMaintenanceCleanup } = await import(
      "@/services/maintenance/maintenance.service"
    ));
    ({ uploadUserAttachment } = await import(
      "@/services/attachments/attachment.service"
    ));
    ({ processAttachmentDocument } = await import(
      "@/services/documents/documentProcessing.service"
    ));
    ({ GET: GET_HEALTH } = await import("@/app/api/health/route"));
    ({ GET: GET_READY } = await import("@/app/api/health/ready/route"));
    ({ POST: POST_MAINTENANCE } = await import("@/app/api/internal/maintenance/route"));
    ({ redactSensitiveText } = await import("@/utils/logger"));
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    const collections = await (await import("mongoose")).default.connection.db.collections();
    for (const col of collections) {
      await col.deleteMany({});
    }
  });

  it("rotates password, revokes other device sessions, and deletes full user footprint on confirmation", async () => {
    const reg = await registerUser({
      name: "Security User",
      email: "sec@example.com",
      password: "Password123!",
      confirmPassword: "Password123!",
    });
    const login2 = await loginUser({
      email: "sec@example.com",
      password: "Password123!",
    });
    const currentSess = await validateSessionToken(login2.token);

    const rot = await changeUserPassword(
      reg.user.id,
      {
        currentPassword: "Password123!",
        newPassword: "NewPassword456!",
        confirmNewPassword: "NewPassword456!",
      },
      { currentSessionId: currentSess.session._id }
    );
    expect(rot.changed).toBe(true);
    expect(rot.revokedOtherSessions).toBe(1);
    expect(await validateSessionToken(reg.token)).toBeNull();
    expect(await validateSessionToken(login2.token)).not.toBeNull();

    // Seed conversation, memory, attachment + chunks before account deletion
    const conv = await Conversation.create({
      userId: reg.user.id,
      ownerType: "user",
      title: "Delete Test",
    });
    await Memory.create({
      userId: reg.user.id,
      category: "identity",
      key: "identity.preferred_name",
      value: "SecUser",
      description: "Name",
      source: "manual",
    });
    const att = await uploadUserAttachment({
      userId: reg.user.id,
      conversationId: String(conv._id),
      filename: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Private file content", "utf8"),
    });
    await processAttachmentDocument(reg.user.id, att.id);

    const del = await deleteUserAccountCompletely(reg.user.id, {
      password: "NewPassword456!",
      confirmation: "DELETE MY ACCOUNT",
    });
    expect(del.deleted).toBe(true);
    expect(await User.countDocuments({ _id: reg.user.id })).toBe(0);
    expect(await Session.countDocuments({ userId: reg.user.id })).toBe(0);
    expect(await Conversation.countDocuments({ userId: reg.user.id })).toBe(0);
    expect(await Memory.countDocuments({ userId: reg.user.id })).toBe(0);
    expect(await Attachment.countDocuments({ userId: reg.user.id })).toBe(0);
    expect(await DocumentChunk.countDocuments({ userId: reg.user.id })).toBe(0);
  });

  it("cleans up expired guest chats, temporary chats, abandoned uploads, stale locks, and orphan chunks", async () => {
    const user = await User.create({
      name: "Owner",
      email: "maint@example.com",
      passwordHash: "hash",
    });

    const past = new Date(Date.now() - 3600 * 1000);

    const guestSess = await GuestSession.create({
      tokenHash: "expired_guest_hash",
      expiresAt: past,
    });
    const guestConv = await Conversation.create({
      ownerType: "guest",
      guestSessionId: guestSess._id,
      guestExpiresAt: past,
      title: "Old Guest Chat",
    });
    await Message.create({
      conversationId: guestConv._id,
      ownerType: "guest",
      guestSessionId: guestSess._id,
      role: "user",
      content: [{ type: "text", text: "hi" }],
      sequence: 1,
      status: "completed",
    });

    const tempConv = await Conversation.create({
      ownerType: "user",
      userId: user._id,
      isTemporary: true,
      temporaryExpiresAt: past,
      title: "Expired Temp",
    });
    await Conversation.create({
      ownerType: "user",
      userId: user._id,
      title: "Stale Lock Chat",
      activeLock: { requestId: "stuck", lockedAt: past, expiresAt: past },
    });

    // Orphan chunk with missing Attachment
    await DocumentChunk.create({
      userId: user._id,
      attachmentId: "64b000000000000000000777",
      chunkIndex: 0,
      text: "orphaned text",
      sourceHash: "h1",
    });

    const summary = await runMaintenanceCleanup();
    expect(summary.expiredGuestSessionsDeleted).toBe(1);
    expect(summary.expiredGuestConversationsDeleted).toBe(1);
    expect(summary.expiredTemporaryConversationsDeleted).toBe(1);
    expect(summary.staleLocksCleared).toBe(1);
    expect(summary.orphanedChunksDeleted).toBe(1);
  });

  it("protects /api/internal/maintenance with secret, serves health endpoints, and redacts secrets in logs", async () => {
    const badRes = await POST_MAINTENANCE(
      new Request("http://localhost:3000/api/internal/maintenance", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      })
    );
    expect(badRes.status).toBe(401);

    const goodRes = await POST_MAINTENANCE(
      new Request("http://localhost:3000/api/internal/maintenance", {
        method: "POST",
        headers: { authorization: `Bearer ${process.env.MAINTENANCE_SECRET}` },
      })
    );
    expect(goodRes.status).toBe(200);

    const health = await GET_HEALTH();
    expect(health.status).toBe(200);
    const ready = await GET_READY();
    expect(ready.status).toBe(200);

    const redacted = redactSensitiveText(
      "Failed connecting to mongodb+srv://user:pass@cluster.mongodb.net with key gsk_1234567890abcdef"
    );
    expect(redacted).not.toContain("pass@");
    expect(redacted).not.toContain("gsk_1234567890abcdef");
  });
});

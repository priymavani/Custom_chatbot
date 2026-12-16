import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) =>
      name === "novachat_session" ? { value: globalThis.__adminTestCookie || "" } : undefined,
  }),
}));

let mongod;
let connectToDatabase;
let disconnectFromDatabase;
let User;
let Conversation;
let Message;
let registerUser;
let loginUser;
let createSession;
let validateSessionToken;
let updateAdminUser;
let getAdminOverviewMetrics;
let reserveDailyAiQuota;
let releaseDailyAiQuota;
let reserveDailySearchQuota;
let recordUsageLog;
let GET_ADMIN_OVERVIEW;
let PATCH_ADMIN_USER;

describe("Milestone 6D — Administration, Suspension & Resource Limits", () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.BCRYPT_SALT_ROUNDS = "4";
    process.env.USER_DAILY_AI_REQUEST_LIMIT = "2";
    process.env.GLOBAL_DAILY_AI_REQUEST_LIMIT = "5";
    process.env.USER_DAILY_SEARCH_LIMIT = "1";

    ({ connectToDatabase, disconnectFromDatabase } = await import("@/lib/mongodb"));
    await connectToDatabase();

    User = (await import("@/models/User")).default;
    Conversation = (await import("@/models/Conversation")).default;
    Message = (await import("@/models/Message")).default;
    ({ registerUser, loginUser } = await import("@/services/auth/auth.service"));
    ({ createSession, validateSessionToken } = await import(
      "@/services/auth/session.service"
    ));
    ({ updateAdminUser, getAdminOverviewMetrics } = await import(
      "@/services/admin/admin.service"
    ));
    ({
      reserveDailyAiQuota,
      releaseDailyAiQuota,
      reserveDailySearchQuota,
      recordUsageLog,
    } = await import("@/services/usage/usage.service"));
    ({ GET: GET_ADMIN_OVERVIEW } = await import("@/app/api/admin/overview/route"));
    ({ PATCH: PATCH_ADMIN_USER } = await import("@/app/api/admin/users/[id]/route"));
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    globalThis.__adminTestCookie = "";
    const collections = await (await import("mongoose")).default.connection.db.collections();
    for (const col of collections) {
      await col.deleteMany({});
    }
  });

  it("prevents public signup privilege escalation and enforces admin RBAC on endpoints", async () => {
    await expect(
      registerUser({
        name: "Evil User",
        email: "evil@example.com",
        password: "Password123!",
        confirmPassword: "Password123!",
        role: "admin",
      })
    ).rejects.toMatchObject({ code: "INVALID_REQUEST", status: 400 });

    const { user, token } = await registerUser({
      name: "Normal User",
      email: "normal@example.com",
      password: "Password123!",
      confirmPassword: "Password123!",
    });
    expect(user.role).toBe("user");

    // Unauthenticated rejected 401
    globalThis.__adminTestCookie = "";
    const guestRes = await GET_ADMIN_OVERVIEW(new Request("http://localhost:3000/api/admin/overview"));
    expect(guestRes.status).toBe(401);

    // Normal authenticated user rejected 403
    globalThis.__adminTestCookie = token;
    const normalRes = await GET_ADMIN_OVERVIEW(new Request("http://localhost:3000/api/admin/overview"));
    expect(normalRes.status).toBe(403);
  });

  it("suspends users, revokes active sessions, logs audit trail, and protects the last active admin", async () => {
    const admin = await User.create({
      name: "Admin One",
      email: "admin1@example.com",
      passwordHash: "hash",
      role: "admin",
    });
    const member = await User.create({
      name: "Member One",
      email: "member@example.com",
      passwordHash: await (await import("bcryptjs")).default.hash("Password123!", 4),
      role: "user",
    });

    const { token: adminToken } = await createSession(admin._id);
    const { token: memberToken } = await createSession(member._id);

    // Cannot suspend the last remaining active admin
    await expect(
      updateAdminUser(String(admin._id), String(admin._id), { accountStatus: "suspended" })
    ).rejects.toMatchObject({ status: 409 });

    // Suspend member via API route -> invalidates member session immediately
    globalThis.__adminTestCookie = adminToken;
    const suspendRes = await PATCH_ADMIN_USER(
      new Request(`http://localhost:3000/api/admin/users/${member._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ accountStatus: "suspended" }),
      }),
      { params: Promise.resolve({ id: String(member._id) }) }
    );
    expect(suspendRes.status).toBe(200);
    expect(await validateSessionToken(memberToken)).toBeNull();

    // Suspended user login blocked cleanly
    await expect(
      loginUser({ email: "member@example.com", password: "Password123!" })
    ).rejects.toMatchObject({ code: "ACCOUNT_SUSPENDED", status: 403 });
  });

  it("enforces daily AI & search quotas with reservation rollback and exposes non-PII admin aggregates", async () => {
    const user = await User.create({
      name: "Quota User",
      email: "quota@example.com",
      passwordHash: "hash",
    });
    const conv = await Conversation.create({
      userId: user._id,
      ownerType: "user",
      title: "Private Secret Chat",
    });
    await Message.create({
      conversationId: conv._id,
      ownerType: "user",
      userId: user._id,
      role: "user",
      content: [{ type: "text", text: "Top secret prompt never shown to admin" }],
      sequence: 1,
      status: "completed",
    });

    const r1 = await reserveDailyAiQuota({ ownerType: "user", userId: String(user._id) });
    await reserveDailyAiQuota({ ownerType: "user", userId: String(user._id) });
    // 3rd exceeds USER_DAILY_AI_REQUEST_LIMIT=2
    await expect(
      reserveDailyAiQuota({ ownerType: "user", userId: String(user._id) })
    ).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED", status: 429 });

    // Release 1 frees capacity back
    await releaseDailyAiQuota({ ownerType: "user", userId: String(user._id), dayKey: r1.dayKey });
    await reserveDailyAiQuota({ ownerType: "user", userId: String(user._id) });

    // Daily search limit = 1
    await reserveDailySearchQuota({ userId: String(user._id) });
    await expect(
      reserveDailySearchQuota({ userId: String(user._id) })
    ).rejects.toMatchObject({ code: "SEARCH_QUOTA_EXCEEDED", status: 429 });

    await recordUsageLog({
      userId: String(user._id),
      operation: "chat_generation",
      inputTokens: 120,
      outputTokens: 80,
      totalTokens: 200,
      durationMs: 420,
    });

    const overview = await getAdminOverviewMetrics();
    expect(overview.conversations.messages).toBe(1);
    expect(overview.usage.totalTokens).toBe(200);
    expect(JSON.stringify(overview)).not.toContain("Top secret prompt");
  });
});

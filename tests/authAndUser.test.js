// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Session from "@/models/Session";
import User from "@/models/User";
import { loginUser, logoutUser, registerUser } from "@/services/auth/auth.service";
import { hashPassword, verifyPassword } from "@/services/auth/password.service";
import {
  createSession,
  hashSessionToken,
  validateSessionToken,
} from "@/services/auth/session.service";
import {
  getUserProfile,
  updateUserProfile,
  updateUserSettings,
} from "@/services/user/user.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";
import {
  clearTestDatabase,
  setupTestDatabase,
  teardownTestDatabase,
} from "./helpers/testDb";

describe("Authentication, Sessions, and User Profile", () => {
  beforeAll(async () => {
    process.env.BCRYPT_SALT_ROUNDS = "4";
    process.env.AUTH_SESSION_TTL_DAYS = "7";
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it("hashes passwords with bcrypt and rejects passwords exceeding 72 UTF-8 bytes", async () => {
    const hash = await hashPassword("secret-pass-123");
    expect(hash).not.toBe("secret-pass-123");
    expect(await verifyPassword("secret-pass-123", hash)).toBe(true);
    expect(await verifyPassword("wrong-pass", hash)).toBe(false);

    await expect(hashPassword("a".repeat(73))).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_REQUEST,
      status: 400,
    });
  });

  it("registers a user, excludes passwordHash, and rejects duplicate emails", async () => {
    const result = await registerUser({
      name: "Priy Mavani",
      email: "PRIY@Example.com ",
      password: "password123",
      confirmPassword: "password123",
    });

    expect(result.user.email).toBe("priy@example.com");
    expect(result.user.passwordHash).toBeUndefined();
    expect(result.token).toBeTruthy();

    // Default User.findById excludes passwordHash
    const dbUser = await User.findById(result.user.id);
    expect(dbUser.passwordHash).toBeUndefined();

    // Session stores SHA-256 hash, never plaintext token
    const storedSession = await Session.findOne({ userId: result.user.id });
    expect(storedSession.tokenHash).toBe(hashSessionToken(result.token));
    expect(storedSession.tokenHash).not.toBe(result.token);

    await expect(
      registerUser({
        name: "Duplicate",
        email: "priy@example.com",
        password: "password123",
        confirmPassword: "password123",
      })
    ).rejects.toMatchObject({
      code: ERROR_CODES.DUPLICATE_EMAIL,
      status: 409,
    });
  });

  it("validates login credentials, updates lastLoginAt, and returns generic 401 on mismatch", async () => {
    await registerUser({
      name: "Priy",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });

    const loginRes = await loginUser({
      email: "priy@example.com",
      password: "password123",
    });
    expect(loginRes.user.lastLoginAt).toBeTruthy();

    await expect(
      loginUser({ email: "priy@example.com", password: "wrong-password" })
    ).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_CREDENTIALS,
      status: 401,
    });

    await expect(
      loginUser({ email: "unknown@example.com", password: "password123" })
    ).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_CREDENTIALS,
      status: 401,
    });
  });

  it("explicitly rejects expired sessions and revokes session on logout", async () => {
    const reg = await registerUser({
      name: "Priy",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });

    expect(await validateSessionToken(reg.token)).not.toBeNull();
    expect(await validateSessionToken("invalid_token_xyz")).toBeNull();

    // Force-expire session in MongoDB and verify explicit expiration check rejects it
    await Session.updateOne(
      { tokenHash: hashSessionToken(reg.token) },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    expect(await validateSessionToken(reg.token)).toBeNull();

    // Create a fresh session and verify logout deletes it
    const fresh = await createSession(reg.user.id);
    expect(await validateSessionToken(fresh.token)).not.toBeNull();
    await logoutUser(fresh.token);
    expect(await validateSessionToken(fresh.token)).toBeNull();
  });

  it("enforces database-backed authentication rate limiting", async () => {
    const key = "auth:login:test-ip";
    for (let i = 0; i < 3; i += 1) {
      const res = await checkPersistentRateLimit(key, { windowMs: 60000, maxRequests: 3 });
      expect(res.allowed).toBe(true);
    }

    const blocked = await checkPersistentRateLimit(key, { windowMs: 60000, maxRequests: 3 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("updates user profile & preferences and blocks mass assignment of protected fields", async () => {
    const reg = await registerUser({
      name: "Priy",
      email: "priy@example.com",
      password: "password123",
      confirmPassword: "password123",
    });

    const updatedProfile = await updateUserProfile(reg.user.id, {
      name: "Priy M.",
    });
    expect(updatedProfile.name).toBe("Priy M.");

    const updatedSettings = await updateUserSettings(reg.user.id, {
      theme: "dark",
      preferredLanguage: "en",
    });
    expect(updatedSettings.theme).toBe("dark");

    const fetched = await getUserProfile(reg.user.id);
    expect(fetched.name).toBe("Priy M.");
    expect(fetched.preferences.theme).toBe("dark");

    await expect(
      updateUserProfile(reg.user.id, { email: "hacked@example.com" })
    ).rejects.toThrowError(AppError);
  });
});

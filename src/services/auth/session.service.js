import "server-only";
import crypto from "node:crypto";
import { getAuthConfig } from "@/config/app.config";
import { connectToDatabase } from "@/lib/mongodb";
import Session from "@/models/Session";
import User from "@/models/User";

const ACCESS_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Generates a cryptographically secure opaque session token (256-bit entropy).
 */
export function generateSessionToken() {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Computes a deterministic SHA-256 hash of a session token for database storage.
 */
export function hashSessionToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

/**
 * Creates a database-backed session and returns the raw token for cookie storage.
 */
export async function createSession(userId, { userAgent = null } = {}) {
  await connectToDatabase();
  const { sessionTtlMs } = getAuthConfig();

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = new Date(now + sessionTtlMs);

  const session = await Session.create({
    userId,
    tokenHash,
    userAgent: userAgent ? String(userAgent).slice(0, 300) : null,
    expiresAt,
    lastAccessedAt: new Date(now),
    createdAt: new Date(now),
  });

  return {
    token,
    session,
    expiresAt,
  };
}

/**
 * Validates a raw cookie session token against MongoDB.
 * Explicitly checks expiration rather than relying solely on MongoDB TTL cleanup.
 */
export async function validateSessionToken(token) {
  if (!token || typeof token !== "string") {
    return null;
  }

  await connectToDatabase();
  const tokenHash = hashSessionToken(token);
  const session = await Session.findOne({ tokenHash });

  if (!session) {
    return null;
  }

  const now = new Date();
  if (session.expiresAt <= now) {
    await Session.deleteOne({ _id: session._id }).catch(() => {});
    return null;
  }

  const user = await User.findById(session.userId);
  if (!user || user.accountStatus === "suspended") {
    await Session.deleteOne({ _id: session._id }).catch(() => {});
    return null;
  }

  if (now.getTime() - new Date(session.lastAccessedAt).getTime() > ACCESS_TOUCH_INTERVAL_MS) {
    await Session.updateOne(
      { _id: session._id },
      { $set: { lastAccessedAt: now } }
    ).catch(() => {});
  }

  return {
    session,
    user,
  };
}

export async function revokeSessionByToken(token) {
  if (!token || typeof token !== "string") {
    return;
  }
  await connectToDatabase();
  const tokenHash = hashSessionToken(token);
  await Session.deleteOne({ tokenHash });
}

export async function revokeAllUserSessions(userId, { exceptSessionId = null } = {}) {
  if (!userId) return 0;
  await connectToDatabase();
  const filter = { userId };
  if (exceptSessionId) {
    filter._id = { $ne: exceptSessionId };
  }
  const res = await Session.deleteMany(filter);
  return res.deletedCount || 0;
}

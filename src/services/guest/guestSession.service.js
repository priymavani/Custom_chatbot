import "server-only";
import crypto from "node:crypto";
import { getGuestConfig } from "@/config/app.config";
import { connectToDatabase } from "@/lib/mongodb";
import Conversation from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Message from "@/models/Message";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const ACCESS_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function generateGuestToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashGuestToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function buildGuestUsagePayload(session, config = getGuestConfig()) {
  const maxRequests = config.maxRequests;
  const requestsUsed = session ? session.requestsUsed || 0 : 0;
  const completedResponses = session ? session.completedResponses || 0 : 0;
  const remainingRequests = Math.max(0, maxRequests - requestsUsed);

  return {
    mode: "guest",
    requestsUsed,
    completedResponses,
    maxRequests,
    remainingRequests,
    requiresAuthentication:
      requestsUsed >= maxRequests || session?.status === "exhausted",
  };
}

/**
 * Lazily creates a database-backed guest session when the guest sends their first message.
 */
export async function createGuestSession(config = getGuestConfig()) {
  await connectToDatabase();
  const token = generateGuestToken();
  const tokenHash = hashGuestToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.ttlMs);

  const session = await GuestSession.create({
    tokenHash,
    requestsUsed: 0,
    completedResponses: 0,
    conversationId: null,
    status: "active",
    expiresAt,
    lastAccessedAt: now,
  });

  return { token, session, expiresAt };
}

/**
 * Resolves and validates a guest cookie token against MongoDB.
 * Explicitly checks expiration rather than relying solely on MongoDB TTL cleanup.
 */
export async function resolveGuestSessionFromToken(token, config = getGuestConfig()) {
  if (!token || typeof token !== "string") {
    return { status: "none", session: null };
  }

  await connectToDatabase();
  const tokenHash = hashGuestToken(token);
  const session = await GuestSession.findOne({ tokenHash });

  if (!session) {
    return { status: "invalid", session: null };
  }

  const now = new Date();
  if (session.expiresAt <= now || session.status === "expired") {
    if (session.status !== "expired" && session.status !== "migrated") {
      await GuestSession.updateOne(
        { _id: session._id },
        { $set: { status: "expired" } }
      ).catch(() => {});
      session.status = "expired";
    }
    return { status: "expired", session };
  }

  if (session.status === "migrated") {
    return { status: "migrated", session };
  }

  if (now.getTime() - new Date(session.lastAccessedAt).getTime() > ACCESS_TOUCH_INTERVAL_MS) {
    await GuestSession.updateOne(
      { _id: session._id },
      { $set: { lastAccessedAt: now } }
    ).catch(() => {});
  }

  const effectiveStatus =
    session.requestsUsed >= config.maxRequests || session.status === "exhausted"
      ? "exhausted"
      : "active";

  return { status: effectiveStatus, session };
}

/**
 * Atomically reserves one guest AI request slot before calling Groq.
 * Prevents concurrent tabs or duplicate requests from exceeding maxRequests.
 */
export async function reserveGuestRequest(guestSessionId, config = getGuestConfig()) {
  await connectToDatabase();
  const now = new Date();

  const updated = await GuestSession.findOneAndUpdate(
    {
      _id: guestSessionId,
      status: "active",
      expiresAt: { $gt: now },
      requestsUsed: { $lt: config.maxRequests },
    },
    {
      $inc: { requestsUsed: 1 },
      $set: { lastAccessedAt: now },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    const current = await GuestSession.findById(guestSessionId).lean();
    if (!current) {
      throw new AppError(ERROR_CODES.GUEST_SESSION_INVALID, "Invalid guest session.", {
        status: 401,
      });
    }
    if (new Date(current.expiresAt) <= now || current.status === "expired") {
      throw new AppError(
        ERROR_CODES.GUEST_SESSION_EXPIRED,
        "Your guest session has expired. Please log in or start a new session.",
        { status: 401 }
      );
    }
    if (current.status === "migrated") {
      throw new AppError(
        ERROR_CODES.AUTHENTICATION_REQUIRED,
        "This guest conversation has been saved to an account. Please log in to continue.",
        { status: 401 }
      );
    }
    throw new AppError(
      ERROR_CODES.GUEST_LIMIT_REACHED,
      "Log in or create an account to continue chatting.",
      { status: 403 }
    );
  }

  if (updated.requestsUsed >= config.maxRequests && updated.status !== "exhausted") {
    await GuestSession.updateOne(
      { _id: updated._id },
      { $set: { status: "exhausted" } }
    ).catch(() => {});
    updated.status = "exhausted";
  }

  return updated;
}

/**
 * Releases a previously reserved guest slot ONLY when a failure occurred
 * before a billable Groq provider request started.
 */
export async function releaseGuestReservation(guestSessionId, config = getGuestConfig()) {
  await connectToDatabase();
  const now = new Date();

  const updated = await GuestSession.findOneAndUpdate(
    {
      _id: guestSessionId,
      status: { $in: ["active", "exhausted"] },
      expiresAt: { $gt: now },
      requestsUsed: { $gt: 0 },
    },
    {
      $inc: { requestsUsed: -1 },
      $set: { lastAccessedAt: now },
    },
    { returnDocument: "after" }
  );

  if (updated && updated.requestsUsed < config.maxRequests && updated.status === "exhausted") {
    await GuestSession.updateOne(
      { _id: updated._id },
      { $set: { status: "active" } }
    ).catch(() => {});
    updated.status = "active";
  }

  return updated;
}

/**
 * Records a successfully completed guest AI response.
 */
export async function recordGuestCompletedResponse(
  guestSessionId,
  config = getGuestConfig()
) {
  await connectToDatabase();
  const now = new Date();

  const updated = await GuestSession.findOneAndUpdate(
    {
      _id: guestSessionId,
      status: { $in: ["active", "exhausted"] },
    },
    {
      $inc: { completedResponses: 1 },
      $set: { lastAccessedAt: now },
    },
    { returnDocument: "after" }
  );

  if (updated && updated.requestsUsed >= config.maxRequests && updated.status !== "exhausted") {
    await GuestSession.updateOne(
      { _id: updated._id },
      { $set: { status: "exhausted" } }
    ).catch(() => {});
    updated.status = "exhausted";
  }

  return updated;
}

/**
 * Safely cleans up expired, un-migrated guest conversations, messages, and sessions.
 * Strictly requires `ownerType: "guest"` and `userId: null` so migrated conversations
 * are never touched by guest cleanup.
 */
export async function cleanupExpiredGuestData({ batchLimit = 200 } = {}) {
  await connectToDatabase();
  const now = new Date();

  const expiredConvs = await Conversation.find({
    ownerType: "guest",
    userId: null,
    guestExpiresAt: { $lte: now },
  })
    .select("_id")
    .limit(batchLimit)
    .lean();

  const convIds = expiredConvs.map((c) => c._id);
  let deletedMessages = 0;
  let deletedConversations = 0;

  if (convIds.length > 0) {
    const msgRes = await Message.deleteMany({
      conversationId: { $in: convIds },
      ownerType: "guest",
      userId: null,
    });
    deletedMessages = msgRes.deletedCount || 0;

    const convRes = await Conversation.deleteMany({
      _id: { $in: convIds },
      ownerType: "guest",
      userId: null,
    });
    deletedConversations = convRes.deletedCount || 0;
  }

  const sessionRes = await GuestSession.deleteMany({
    status: { $ne: "migrated" },
    expiresAt: { $lte: now },
  });

  return {
    deletedConversations,
    deletedMessages,
    deletedGuestSessions: sessionRes.deletedCount || 0,
  };
}

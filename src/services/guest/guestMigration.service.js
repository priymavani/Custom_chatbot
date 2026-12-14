import "server-only";
import { connectToDatabase, runInOptionalTransaction, toObjectId } from "@/lib/mongodb";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Message from "@/models/Message";
import {
  acquireGuestConversationLock,
  releaseGuestConversationLock,
} from "@/services/guest/guestChat.service";
import { hashGuestToken } from "@/services/guest/guestSession.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

/**
 * Securely migrates an anonymous guest conversation and its messages to an
 * authenticated user's account. Idempotent for repeated calls by the same user
 * and protected against cross-user claiming or concurrent generation.
 */
export async function migrateGuestConversationToUser({ userId, guestToken }) {
  if (!userId) {
    throw new AppError(ERROR_CODES.UNAUTHORIZED, "Authentication required.", {
      status: 401,
    });
  }

  if (!guestToken || typeof guestToken !== "string") {
    throw new AppError(
      ERROR_CODES.GUEST_SESSION_INVALID,
      "No guest conversation session was found to migrate.",
      { status: 404 }
    );
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const tokenHash = hashGuestToken(guestToken);
  const guestSession = await GuestSession.findOne({ tokenHash });

  if (!guestSession) {
    throw new AppError(
      ERROR_CODES.GUEST_SESSION_INVALID,
      "Guest session not found or already cleaned up.",
      { status: 404 }
    );
  }

  const now = new Date();
  if (guestSession.status === "migrated") {
    if (String(guestSession.migratedToUserId) === String(userObjectId)) {
      const existingConv = guestSession.conversationId
        ? await Conversation.findOne({
            _id: guestSession.conversationId,
            userId: userObjectId,
            ownerType: "user",
          })
        : null;
      return {
        migrated: Boolean(existingConv),
        alreadyMigrated: true,
        conversation: existingConv ? toPublicConversation(existingConv) : null,
      };
    }

    throw new AppError(
      ERROR_CODES.GUEST_MIGRATION_CONFLICT,
      "This guest conversation has already been claimed by another account.",
      { status: 409 }
    );
  }

  if (guestSession.expiresAt <= now || guestSession.status === "expired") {
    throw new AppError(
      ERROR_CODES.GUEST_SESSION_EXPIRED,
      "Guest session has expired and can no longer be migrated.",
      { status: 410 }
    );
  }

  if (!guestSession.conversationId) {
    await GuestSession.updateOne(
      { _id: guestSession._id, status: { $ne: "migrated" } },
      {
        $set: {
          status: "migrated",
          migratedToUserId: userObjectId,
          migratedAt: now,
        },
      }
    );
    return { migrated: false, alreadyMigrated: false, conversation: null };
  }

  const convId = guestSession.conversationId;
  const lockRequestId = `mig_${String(userObjectId)}_${Date.now()}`;

  // Check if conversation was already partially migrated in a prior standalone failure
  const existingUserConv = await Conversation.findOne({
    _id: convId,
    ownerType: "user",
    userId: userObjectId,
  });

  let acquiredLock = false;
  if (!existingUserConv) {
    await acquireGuestConversationLock(guestSession._id, convId, lockRequestId);
    acquiredLock = true;
  }

  try {
    const migratedConv = await runInOptionalTransaction(async (session) => {
      const options = session ? { session } : {};

      const conv = await Conversation.findOne(
        {
          _id: convId,
          $or: [
            { ownerType: "guest", guestSessionId: guestSession._id, userId: null },
            { ownerType: "user", userId: userObjectId },
          ],
        },
        null,
        options
      );

      if (!conv) {
        throw new AppError(
          ERROR_CODES.GUEST_MIGRATION_FAILED,
          "Guest conversation could not be located for migration.",
          { status: 404 }
        );
      }

      if (conv.ownerType === "guest") {
        conv.ownerType = "user";
        conv.userId = userObjectId;
        conv.guestSessionId = null;
        conv.guestExpiresAt = null;
        conv.activeLock = null;
        await conv.save(options);
      } else if (String(conv.userId) !== String(userObjectId)) {
        throw new AppError(
          ERROR_CODES.GUEST_MIGRATION_CONFLICT,
          "This guest conversation has already been claimed by another account.",
          { status: 409 }
        );
      }

      await Message.updateMany(
        {
          conversationId: convId,
          ownerType: "guest",
          guestSessionId: guestSession._id,
        },
        {
          $set: {
            ownerType: "user",
            userId: userObjectId,
            guestSessionId: null,
            guestExpiresAt: null,
          },
        },
        options
      );

      await GuestSession.updateOne(
        {
          _id: guestSession._id,
          $or: [
            { status: { $ne: "migrated" } },
            { migratedToUserId: userObjectId },
          ],
        },
        {
          $set: {
            status: "migrated",
            migratedToUserId: userObjectId,
            migratedAt: new Date(),
          },
        },
        options
      );

      return conv;
    });

    return {
      migrated: true,
      alreadyMigrated: false,
      conversation: toPublicConversation(migratedConv),
    };
  } catch (error) {
    if (acquiredLock) {
      await releaseGuestConversationLock(guestSession._id, convId, lockRequestId);
    }
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      ERROR_CODES.GUEST_MIGRATION_FAILED,
      "Unable to save your guest conversation right now. Please retry.",
      { status: 500, retryable: true, cause: error }
    );
  }
}

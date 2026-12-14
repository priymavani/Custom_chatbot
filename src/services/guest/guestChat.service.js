import "server-only";
import { connectToDatabase, runInOptionalTransaction, toObjectId } from "@/lib/mongodb";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Message, { toPublicMessage } from "@/models/Message";
import { deriveConversationTitle } from "@/services/conversation/conversation.service";
import { recoverStaleStreamingMessages } from "@/services/message/message.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const DEFAULT_LOCK_TTL_MS = 90 * 1000;

export function guestOwnerFilter(guestSessionObjectId) {
  return {
    ownerType: "guest",
    guestSessionId: guestSessionObjectId,
    userId: null,
  };
}

export async function getOwnedGuestConversationDoc(guestSessionId, conversationId) {
  await connectToDatabase();
  const guestObjectId = toObjectId(guestSessionId, "guestSessionId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const conversation = await Conversation.findOne({
    _id: convObjectId,
    ...guestOwnerFilter(guestObjectId),
  });

  if (!conversation) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
      status: 404,
    });
  }

  return conversation;
}

/**
 * Returns the single active temporary conversation for a guest session,
 * creating and linking it lazily if one does not yet exist.
 */
export async function getOrCreateGuestConversation(
  guestSession,
  { requestedConversationId = null, title = "New Chat" } = {}
) {
  await connectToDatabase();
  const guestObjectId = toObjectId(guestSession._id, "guestSessionId");

  if (requestedConversationId) {
    // Reject mismatched or manipulated conversation IDs
    return getOwnedGuestConversationDoc(guestObjectId, requestedConversationId);
  }

  if (guestSession.conversationId) {
    const existing = await Conversation.findOne({
      _id: guestSession.conversationId,
      ...guestOwnerFilter(guestObjectId),
    });
    if (existing) {
      return existing;
    }
  }

  const created = await Conversation.create({
    ownerType: "guest",
    userId: null,
    guestSessionId: guestObjectId,
    guestExpiresAt: guestSession.expiresAt,
    title: deriveConversationTitle(title),
    lastMessageAt: new Date(),
  });

  // Atomically link conversationId onto GuestSession; if another concurrent call
  // linked first, clean up our duplicate and return the canonical one.
  const linked = await GuestSession.findOneAndUpdate(
    { _id: guestObjectId, conversationId: null },
    { $set: { conversationId: created._id } },
    { returnDocument: "after" }
  );

  if (!linked) {
    const freshSession = await GuestSession.findById(guestObjectId).lean();
    if (freshSession?.conversationId) {
      await Conversation.deleteOne({ _id: created._id }).catch(() => {});
      return getOwnedGuestConversationDoc(guestObjectId, freshSession.conversationId);
    }
  } else {
    guestSession.conversationId = created._id;
  }

  return created;
}

export async function acquireGuestConversationLock(
  guestSessionId,
  conversationId,
  requestId,
  { ttlMs = DEFAULT_LOCK_TTL_MS } = {}
) {
  await connectToDatabase();
  const guestObjectId = toObjectId(guestSessionId, "guestSessionId");
  const convObjectId = toObjectId(conversationId, "conversationId");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  const locked = await Conversation.findOneAndUpdate(
    {
      _id: convObjectId,
      ...guestOwnerFilter(guestObjectId),
      $or: [
        { activeLock: null },
        { "activeLock.expiresAt": { $lte: now } },
      ],
    },
    {
      $set: {
        activeLock: {
          requestId: String(requestId),
          lockedAt: now,
          expiresAt,
        },
      },
    },
    { returnDocument: "after" }
  );

  if (!locked) {
    const exists = await Conversation.exists({
      _id: convObjectId,
      ...guestOwnerFilter(guestObjectId),
    });
    if (!exists) {
      throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
        status: 404,
      });
    }
    throw new AppError(
      ERROR_CODES.CONCURRENT_GENERATION,
      "Another generation or update is currently in progress for this conversation.",
      { status: 409, retryable: true }
    );
  }

  return locked;
}

export async function releaseGuestConversationLock(
  guestSessionId,
  conversationId,
  requestId
) {
  await connectToDatabase();
  const guestObjectId = toObjectId(guestSessionId, "guestSessionId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  await Conversation.updateOne(
    {
      _id: convObjectId,
      ...guestOwnerFilter(guestObjectId),
      "activeLock.requestId": String(requestId),
    },
    { $set: { activeLock: null } }
  ).catch(() => {});
}

export async function getGuestConversationWithMessages(guestSession) {
  if (!guestSession || !guestSession.conversationId) {
    return { conversation: null, messages: [] };
  }

  await connectToDatabase();
  const guestObjectId = toObjectId(guestSession._id, "guestSessionId");
  const ownerFilter = guestOwnerFilter(guestObjectId);

  const conversation = await Conversation.findOne({
    _id: guestSession.conversationId,
    ...ownerFilter,
  });

  if (!conversation) {
    return { conversation: null, messages: [] };
  }

  await recoverStaleStreamingMessages(ownerFilter, conversation._id);

  const messages = await Message.find({
    conversationId: conversation._id,
    ...ownerFilter,
  })
    .sort({ sequence: 1 })
    .lean();

  return {
    conversation: toPublicConversation(conversation),
    messages: messages.map(toPublicMessage),
  };
}

/**
 * Deletes the temporary guest conversation and its messages while preserving
 * `requestsUsed` and `completedResponses` so clearing chat never resets quota.
 */
export async function deleteGuestConversation(guestSession) {
  if (!guestSession || !guestSession.conversationId) {
    return { deleted: false };
  }

  const guestObjectId = toObjectId(guestSession._id, "guestSessionId");
  const convObjectId = toObjectId(guestSession.conversationId, "conversationId");
  const lockRequestId = `gdel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  await acquireGuestConversationLock(guestObjectId, convObjectId, lockRequestId);

  try {
    await runInOptionalTransaction(async (session) => {
      const options = session ? { session } : {};
      await Message.deleteMany(
        { conversationId: convObjectId, ...guestOwnerFilter(guestObjectId) },
        options
      );
      await Conversation.findOneAndDelete(
        { _id: convObjectId, ...guestOwnerFilter(guestObjectId) },
        options
      );
      await GuestSession.updateOne(
        { _id: guestObjectId, conversationId: convObjectId },
        { $set: { conversationId: null } },
        options
      );
    });
  } catch (error) {
    await releaseGuestConversationLock(guestObjectId, convObjectId, lockRequestId);
    throw error;
  }

  return { deleted: true };
}

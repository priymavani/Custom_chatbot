import "server-only";
import { connectToDatabase, runInOptionalTransaction, toObjectId } from "@/lib/mongodb";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import Message from "@/models/Message";
import { deleteConversationDerivedContext } from "@/services/context/contextInvalidation.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const DEFAULT_LOCK_TTL_MS = 90 * 1000;

export function userOwnerFilter(userObjectId) {
  return {
    userId: userObjectId,
    $or: [{ ownerType: "user" }, { ownerType: { $exists: false } }],
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function deriveConversationTitle(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "New Chat";
  return cleaned.length > 60 ? `${cleaned.slice(0, 60)}...` : cleaned;
}

export async function createConversation(
  userId,
  { title = "New Chat", isTemporary = false, temporaryTtlHours = 24 } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const now = new Date();
  const temporaryExpiresAt = isTemporary
    ? new Date(now.getTime() + Math.max(1, Number(temporaryTtlHours) || 24) * 3600000)
    : null;

  const conversation = await Conversation.create({
    ownerType: "user",
    userId: userObjectId,
    guestSessionId: null,
    guestExpiresAt: null,
    isTemporary: Boolean(isTemporary),
    temporaryExpiresAt,
    title: deriveConversationTitle(title),
    lastMessageAt: now,
  });

  return toPublicConversation(conversation);
}

export async function cleanupExpiredTemporaryChats() {
  await connectToDatabase();
  const now = new Date();
  const expiredConvs = await Conversation.find({
    isTemporary: true,
    temporaryExpiresAt: { $lte: now },
  })
    .select("_id")
    .lean();

  if (expiredConvs.length === 0) {
    return { deletedConversations: 0 };
  }

  const convIds = expiredConvs.map((c) => c._id);
  await Message.deleteMany({ conversationId: { $in: convIds }, isTemporary: true });
  const res = await Conversation.deleteMany({ _id: { $in: convIds }, isTemporary: true });
  return { deletedConversations: res.deletedCount || 0 };
}

export async function getOwnedConversationDoc(userId, conversationId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const conversation = await Conversation.findOne({
    _id: convObjectId,
    ...userOwnerFilter(userObjectId),
  });

  if (!conversation) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
      status: 404,
    });
  }

  return conversation;
}

export async function getConversationById(userId, conversationId) {
  const conversation = await getOwnedConversationDoc(userId, conversationId);
  return toPublicConversation(conversation);
}

export async function listConversations(
  userId,
  { page = 1, limit = 30, search = "", archived = "false", sort = "recent" } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");

  const ownerFilter = userOwnerFilter(userObjectId);
  const query = {
    userId: userObjectId,
    isTemporary: { $ne: true },
    $and: [{ $or: ownerFilter.$or }],
  };

  if (archived === "true") {
    query.isArchived = true;
  } else if (archived === "false") {
    query.isArchived = false;
  }

  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) {
    const safeRegex = new RegExp(escapeRegex(trimmedSearch), "i");
    let matchingConvIds = [];

    try {
      matchingConvIds = await Message.distinct("conversationId", {
        userId: userObjectId,
        $or: [{ ownerType: "user" }, { ownerType: { $exists: false } }],
        $text: { $search: trimmedSearch },
      });
    } catch {
      matchingConvIds = await Message.distinct("conversationId", {
        userId: userObjectId,
        $or: [{ ownerType: "user" }, { ownerType: { $exists: false } }],
        plainText: { $regex: safeRegex },
      });
    }

    query.$and.push({
      $or: [
        { title: { $regex: safeRegex } },
        ...(matchingConvIds.length > 0 ? [{ _id: { $in: matchingConvIds } }] : []),
      ],
    });
  }

  const sortOrder =
    sort === "oldest"
      ? { isPinned: -1, lastMessageAt: 1, _id: 1 }
      : { isPinned: -1, lastMessageAt: -1, _id: -1 };

  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    Conversation.find(query).sort(sortOrder).skip(skip).limit(limit).lean(),
    Conversation.countDocuments(query),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    conversations: docs.map(toPublicConversation),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function updateConversation(userId, conversationId, updates) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const allowedUpdates = {};
  if (updates.title !== undefined) {
    allowedUpdates.title = String(updates.title).trim();
  }
  if (updates.isPinned !== undefined) {
    allowedUpdates.isPinned = Boolean(updates.isPinned);
  }
  if (updates.isArchived !== undefined) {
    allowedUpdates.isArchived = Boolean(updates.isArchived);
  }

  const updated = await Conversation.findOneAndUpdate(
    { _id: convObjectId, ...userOwnerFilter(userObjectId) },
    { $set: allowedUpdates },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
      status: 404,
    });
  }

  return toPublicConversation(updated);
}

/**
 * Atomically acquires a per-conversation generation/mutation lock for a user-owned conversation.
 */
export async function acquireConversationLock(
  userId,
  conversationId,
  requestId,
  { ttlMs = DEFAULT_LOCK_TTL_MS } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  const ownerFilter = userOwnerFilter(userObjectId);

  const locked = await Conversation.findOneAndUpdate(
    {
      _id: convObjectId,
      userId: userObjectId,
      $and: [
        { $or: ownerFilter.$or },
        {
          $or: [
            { activeLock: null },
            { "activeLock.expiresAt": { $lte: now } },
          ],
        },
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
      ...ownerFilter,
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

export async function releaseConversationLock(userId, conversationId, requestId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  await Conversation.updateOne(
    {
      _id: convObjectId,
      userId: userObjectId,
      "activeLock.requestId": String(requestId),
    },
    { $set: { activeLock: null } }
  ).catch(() => {});
}

export async function deleteConversation(userId, conversationId) {
  const lockRequestId = `del_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await acquireConversationLock(userId, conversationId, lockRequestId);

  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  try {
    await runInOptionalTransaction(async (session) => {
      const options = session ? { session } : {};
      await Message.deleteMany(
        { conversationId: convObjectId, userId: userObjectId },
        options
      );
      const deleted = await Conversation.findOneAndDelete(
        { _id: convObjectId, ...userOwnerFilter(userObjectId) },
        options
      );
      if (!deleted) {
        throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
          status: 404,
        });
      }
    });
    await deleteConversationDerivedContext({ userId, conversationId }).catch(() => {});
    const { deleteConversationAttachments } = await import(
      "@/services/attachments/attachment.service"
    );
    await deleteConversationAttachments(userId, conversationId).catch(() => {});
  } catch (error) {
    await releaseConversationLock(userId, conversationId, lockRequestId);
    throw error;
  }

  return { deletedId: String(convObjectId) };
}

import "server-only";
import { connectToDatabase, runInOptionalTransaction, toObjectId } from "@/lib/mongodb";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import Message, { toPublicMessage } from "@/models/Message";
import { invalidateConversationDerivedContext } from "@/services/context/contextInvalidation.service";
import {
  acquireConversationLock,
  getOwnedConversationDoc,
  releaseConversationLock,
  userOwnerFilter,
} from "@/services/conversation/conversation.service";
import { extractTextFromBlocks } from "@/validations/conversation.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const STALE_STREAMING_THRESHOLD_MS = 2 * 60 * 1000;

/**
 * Recovers stale `streaming` or `pending` message records when no active lock
 * holds the conversation, preventing messages from staying stuck indefinitely.
 */
export async function recoverStaleStreamingMessages(
  ownerFilterOrUserId,
  conversationId
) {
  await connectToDatabase();
  const convObjectId = toObjectId(conversationId, "conversationId");
  const ownerFilter =
    typeof ownerFilterOrUserId === "string"
      ? userOwnerFilter(toObjectId(ownerFilterOrUserId, "userId"))
      : ownerFilterOrUserId;

  const conversation = await Conversation.findOne({
    _id: convObjectId,
    ...ownerFilter,
  })
    .select("activeLock")
    .lean();

  if (!conversation) return;

  const now = new Date();
  const hasActiveLock =
    conversation.activeLock &&
    conversation.activeLock.expiresAt &&
    new Date(conversation.activeLock.expiresAt) > now;

  if (hasActiveLock) return;

  const cutoff = new Date(now.getTime() - STALE_STREAMING_THRESHOLD_MS);
  const staleMessages = await Message.find({
    conversationId: convObjectId,
    ...ownerFilter,
    status: { $in: ["streaming", "pending"] },
    updatedAt: { $lte: cutoff },
  });

  for (const msg of staleMessages) {
    const text = extractTextFromBlocks(msg.content).trim();
    msg.status = text ? "stopped" : "failed";
    await msg.save();
  }
}

export async function listMessages(
  userId,
  conversationId,
  { page = 1, limit = 50 } = {}
) {
  const conversation = await getOwnedConversationDoc(userId, conversationId);
  const userObjectId = toObjectId(userId, "userId");
  const ownerFilter = userOwnerFilter(userObjectId);

  await recoverStaleStreamingMessages(ownerFilter, conversationId);

  const convObjectId = toObjectId(conversationId, "conversationId");
  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    Message.find({ conversationId: convObjectId, ...ownerFilter })
      .sort({ sequence: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Message.countDocuments({ conversationId: convObjectId, ...ownerFilter }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    conversation: toPublicConversation(conversation),
    messages: docs.map(toPublicMessage),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

/**
 * Atomically allocates the next sequence number on the conversation and persists
 * a user or guest message.
 */
export async function createMessageWithSequence({
  ownerType = "user",
  userId = null,
  guestSessionId = null,
  guestExpiresAt = null,
  conversationId,
  role,
  content,
  status = "completed",
  requestId = null,
  replyToMessageId = null,
  metadata = {},
}) {
  await connectToDatabase();
  const convObjectId = toObjectId(conversationId, "conversationId");
  const now = new Date();
  const plainText = extractTextFromBlocks(content).trim();

  let convOwnerFilter;
  let userObjectId = null;
  let guestObjectId = null;

  if (ownerType === "guest") {
    guestObjectId = toObjectId(guestSessionId, "guestSessionId");
    convOwnerFilter = {
      ownerType: "guest",
      guestSessionId: guestObjectId,
      userId: null,
    };
  } else {
    userObjectId = toObjectId(userId, "userId");
    convOwnerFilter = userOwnerFilter(userObjectId);
  }

  const preUpdateConv = await Conversation.findOneAndUpdate(
    { _id: convObjectId, ...convOwnerFilter },
    {
      $inc: { nextSequence: 1, messageCount: 1 },
      $set: { lastMessageAt: now },
    },
    { returnDocument: "before" }
  );

  if (!preUpdateConv) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", {
      status: 404,
    });
  }

  const sequence = preUpdateConv.nextSequence || 1;

  try {
    const doc = await Message.create({
      conversationId: convObjectId,
      ownerType,
      userId: userObjectId,
      guestSessionId: guestObjectId,
      guestExpiresAt: ownerType === "guest" ? guestExpiresAt : null,
      isTemporary: Boolean(preUpdateConv.isTemporary),
      temporaryExpiresAt: preUpdateConv.isTemporary
        ? preUpdateConv.temporaryExpiresAt || null
        : null,
      role,
      content,
      plainText,
      sequence,
      requestId,
      replyToMessageId: replyToMessageId
        ? toObjectId(replyToMessageId, "replyToMessageId")
        : null,
      status,
      metadata: {
        provider: metadata.provider || null,
        model: metadata.model || null,
        inputTokens: metadata.inputTokens ?? null,
        outputTokens: metadata.outputTokens ?? null,
        totalTokens: metadata.totalTokens ?? null,
        finishReason: metadata.finishReason || null,
        toolsUsed: Array.isArray(metadata.toolsUsed) ? metadata.toolsUsed : [],
      },
    });
    return doc;
  } catch (error) {
    await Conversation.updateOne(
      { _id: convObjectId, ...convOwnerFilter, messageCount: { $gt: 0 } },
      { $inc: { messageCount: -1 } }
    ).catch(() => {});
    throw error;
  }
}

export async function findTurnByRequestId(ownerFilter, conversationId, requestId) {
  if (!requestId) return null;
  await connectToDatabase();
  const convObjectId = toObjectId(conversationId, "conversationId");

  const messages = await Message.find({
    conversationId: convObjectId,
    ...ownerFilter,
    requestId: String(requestId),
  })
    .sort({ sequence: 1 })
    .lean();

  if (messages.length === 0) return null;
  return {
    userMessage: messages.find((m) => m.role === "user") || null,
    assistantMessage: messages.find((m) => m.role === "assistant") || null,
  };
}

export async function updateMessageStreamingContent(
  messageId,
  { text, content = null, status, metadata = null }
) {
  await connectToDatabase();
  const update = {};
  if (Array.isArray(content) && content.length > 0) {
    update.content = content;
    update.plainText = extractTextFromBlocks(content).trim();
  } else if (typeof text === "string") {
    update.content = [{ type: "text", text }];
    update.plainText = text.trim();
  }
  if (status) {
    update.status = status;
  }
  if (metadata) {
    if (metadata.provider !== undefined) update["metadata.provider"] = metadata.provider;
    if (metadata.model !== undefined) update["metadata.model"] = metadata.model;
    if (metadata.inputTokens !== undefined)
      update["metadata.inputTokens"] = metadata.inputTokens;
    if (metadata.outputTokens !== undefined)
      update["metadata.outputTokens"] = metadata.outputTokens;
    if (metadata.totalTokens !== undefined)
      update["metadata.totalTokens"] = metadata.totalTokens;
    if (metadata.finishReason !== undefined)
      update["metadata.finishReason"] = metadata.finishReason;
    if (metadata.toolsUsed !== undefined)
      update["metadata.toolsUsed"] = metadata.toolsUsed;
    if (metadata.searchQueries !== undefined)
      update["metadata.searchQueries"] = metadata.searchQueries;
  }

  return Message.findByIdAndUpdate(
    messageId,
    { $set: update },
    { returnDocument: "after" }
  );
}

/**
 * Retrieves bounded chronological messages for server-side LLM context construction.
 * Works uniformly for user-owned and guest-owned conversations.
 */
export async function getMessagesForContext(
  ownerFilterOrUserId,
  conversationId,
  { limit = 40 } = {}
) {
  await connectToDatabase();
  const convObjectId = toObjectId(conversationId, "conversationId");
  const ownerFilter =
    typeof ownerFilterOrUserId === "string"
      ? userOwnerFilter(toObjectId(ownerFilterOrUserId, "userId"))
      : ownerFilterOrUserId;

  const recentDesc = await Message.find({
    conversationId: convObjectId,
    ...ownerFilter,
    status: { $in: ["completed", "stopped"] },
  })
    .sort({ sequence: -1 })
    .limit(limit)
    .lean();

  return recentDesc
    .reverse()
    .map((msg) => ({
      id: String(msg._id),
      role: msg.role,
      status: msg.status,
      content: extractTextFromBlocks(msg.content).trim(),
    }))
    .filter((msg) => msg.content.length > 0);
}

export async function editUserMessageAndTruncateByOwner(
  ownerFilter,
  conversationId,
  messageId,
  newText
) {
  const convObjectId = toObjectId(conversationId, "conversationId");
  const msgObjectId = toObjectId(messageId, "messageId");

  return runInOptionalTransaction(async (session) => {
    const options = session ? { session } : {};
    const target = await Message.findOne(
      {
        _id: msgObjectId,
        conversationId: convObjectId,
        ...ownerFilter,
      },
      null,
      options
    );

    if (!target) {
      throw new AppError(ERROR_CODES.NOT_FOUND, "Message not found.", {
        status: 404,
      });
    }

    if (target.role !== "user") {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, "Only user messages can be edited.", {
        status: 400,
      });
    }

    const trimmed = String(newText || "").trim();
    target.content = [{ type: "text", text: trimmed }];
    target.plainText = trimmed;
    target.status = "completed";
    await target.save(options);

    await Message.deleteMany(
      {
        conversationId: convObjectId,
        ...ownerFilter,
        sequence: { $gt: target.sequence },
      },
      options
    );

    const remainingCount = await Message.countDocuments(
      { conversationId: convObjectId, ...ownerFilter },
      options
    );

    await Conversation.updateOne(
      { _id: convObjectId, ...ownerFilter },
      {
        $set: {
          messageCount: remainingCount,
          lastMessageAt: new Date(),
        },
      },
      options
    );

    return toPublicMessage(target);
  });
}

export async function editUserMessageAndTruncate(
  userId,
  conversationId,
  messageId,
  newText,
  { lockRequestId }
) {
  await acquireConversationLock(userId, conversationId, lockRequestId);
  const ownerFilter = userOwnerFilter(toObjectId(userId, "userId"));

  try {
    const edited = await editUserMessageAndTruncateByOwner(
      ownerFilter,
      conversationId,
      messageId,
      newText
    );
    await invalidateConversationDerivedContext({
      userId,
      conversationId,
      fromSequence: edited.sequence,
    }).catch(() => {});
    return edited;
  } catch (error) {
    await releaseConversationLock(userId, conversationId, lockRequestId);
    throw error;
  }
}

export async function prepareRegenerateTurnByOwner(
  ownerFilter,
  conversationId,
  assistantMessageId
) {
  const convObjectId = toObjectId(conversationId, "conversationId");
  const msgObjectId = toObjectId(assistantMessageId, "messageId");

  return runInOptionalTransaction(async (session) => {
    const options = session ? { session } : {};
    const target = await Message.findOne(
      {
        _id: msgObjectId,
        conversationId: convObjectId,
        ...ownerFilter,
      },
      null,
      options
    );

    if (!target) {
      throw new AppError(ERROR_CODES.NOT_FOUND, "Message not found.", {
        status: 404,
      });
    }

    if (target.role !== "assistant") {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        "Only assistant responses can be regenerated.",
        { status: 400 }
      );
    }

    const precedingUser = await Message.findOne(
      {
        conversationId: convObjectId,
        ...ownerFilter,
        role: "user",
        sequence: { $lt: target.sequence },
      },
      null,
      options
    ).sort({ sequence: -1 });

    if (!precedingUser) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        "No preceding user message found to regenerate from.",
        { status: 400 }
      );
    }

    await Message.deleteMany(
      {
        conversationId: convObjectId,
        ...ownerFilter,
        sequence: { $gte: target.sequence },
      },
      options
    );

    const remainingCount = await Message.countDocuments(
      { conversationId: convObjectId, ...ownerFilter },
      options
    );

    await Conversation.updateOne(
      { _id: convObjectId, ...ownerFilter },
      {
        $set: {
          messageCount: remainingCount,
          lastMessageAt: new Date(),
        },
      },
      options
    );

    return toPublicMessage(precedingUser);
  });
}

export async function prepareRegenerateTurn(
  userId,
  conversationId,
  assistantMessageId,
  { lockRequestId }
) {
  await acquireConversationLock(userId, conversationId, lockRequestId);
  const ownerFilter = userOwnerFilter(toObjectId(userId, "userId"));

  try {
    const preceding = await prepareRegenerateTurnByOwner(
      ownerFilter,
      conversationId,
      assistantMessageId
    );
    await invalidateConversationDerivedContext({
      userId,
      conversationId,
      fromSequence: preceding.sequence + 1,
    }).catch(() => {});
    return preceding;
  } catch (error) {
    await releaseConversationLock(userId, conversationId, lockRequestId);
    throw error;
  }
}

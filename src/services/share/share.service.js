import "server-only";
import crypto from "node:crypto";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import SharedConversation, { toPublicSharedSnapshot } from "@/models/SharedConversation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

function hashShareToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

function sanitizeMessagesForPublicSnapshot(messages = []) {
  return messages.map((msg) => {
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    const safeBlocks = blocks
      .filter((b) => b && (b.type === "text" || b.type === "sources" || b.type === "images"))
      .map((b) => {
        if (b.type === "text") return { type: "text", text: b.text || "" };
        if (b.type === "sources") return { type: "sources", sources: b.sources || [] };
        if (b.type === "images") return { type: "images", images: b.images || [] };
        return b;
      });

    // Exclude private attachment download IDs/links and hidden metadata from shared snapshots
    return {
      role: msg.role,
      content: safeBlocks,
      createdAt: msg.createdAt ? new Date(msg.createdAt).toISOString() : null,
    };
  });
}

export async function createConversationShareLink(
  userId,
  conversationId,
  { expiresInHours = null, featureConfig = getFeatureAndLimitsConfig() } = {}
) {
  if (!featureConfig.chatSharingEnabled) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      "Conversation sharing is disabled on this server.",
      { status: 403 }
    );
  }

  await connectToDatabase();
  if (!isValidObjectId(conversationId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid conversationId.", {
      status: 400,
    });
  }

  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const conversation = await Conversation.findOne({
    _id: convObjectId,
    ownerType: "user",
    userId: userObjectId,
  }).lean();

  if (!conversation) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", { status: 404 });
  }

  if (conversation.isTemporary) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      "Temporary Chats cannot be shared publicly.",
      { status: 403 }
    );
  }

  const messages = await Message.find({
    conversationId: convObjectId,
    ownerType: "user",
    userId: userObjectId,
    status: { $in: ["completed", "stopped"] },
  })
    .sort({ sequence: 1 })
    .limit(300)
    .lean();

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashShareToken(rawToken);
  const expiresAt =
    typeof expiresInHours === "number" && expiresInHours > 0
      ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000)
      : null;

  const doc = await SharedConversation.create({
    userId: userObjectId,
    conversationId: convObjectId,
    tokenHash,
    title: conversation.title || "Shared NovaChat Conversation",
    messages: sanitizeMessagesForPublicSnapshot(messages),
    expiresAt,
  });

  return {
    shareId: String(doc._id),
    token: rawToken,
    shareUrl: `${featureConfig.appUrl.replace(/\/$/, "")}/share/${rawToken}`,
    snapshot: toPublicSharedSnapshot(doc),
  };
}

export async function getPublicSharedSnapshot(rawToken) {
  const token = String(rawToken || "").trim();
  if (!token || token.length < 16) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Shared conversation not found.", {
      status: 404,
    });
  }

  await connectToDatabase();
  const doc = await SharedConversation.findOne({
    tokenHash: hashShareToken(token),
    isRevoked: false,
  }).lean();

  if (!doc) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Shared conversation not found.", {
      status: 404,
    });
  }

  if (doc.expiresAt && new Date(doc.expiresAt).getTime() <= Date.now()) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "This shared link has expired.", {
      status: 404,
    });
  }

  return toPublicSharedSnapshot(doc);
}

export async function revokeConversationShares(userId, conversationId) {
  await connectToDatabase();
  if (!isValidObjectId(conversationId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid conversationId.", {
      status: 400,
    });
  }

  const res = await SharedConversation.updateMany(
    {
      userId: toObjectId(userId, "userId"),
      conversationId: toObjectId(conversationId, "conversationId"),
      isRevoked: false,
    },
    {
      $set: { isRevoked: true, revokedAt: new Date() },
    }
  );

  return { revokedCount: res.modifiedCount || 0 };
}

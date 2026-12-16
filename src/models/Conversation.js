import "server-only";
import mongoose from "mongoose";

const activeLockSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true },
    lockedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    ownerType: {
      type: String,
      enum: ["user", "guest"],
      default: "user",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    guestSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "GuestSession",
      default: null,
    },
    guestExpiresAt: {
      type: Date,
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      default: "New Chat",
      maxlength: 120,
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    isTemporary: {
      type: Boolean,
      default: false,
    },
    temporaryExpiresAt: {
      type: Date,
      default: null,
    },
    messageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    nextSequence: {
      type: Number,
      default: 1,
      min: 1,
    },
    contextRevision: {
      type: Number,
      default: 1,
      min: 1,
    },
    summaryVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    activeLock: {
      type: activeLockSchema,
      default: null,
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

conversationSchema.pre("validate", function enforceSingleOwner() {
  if (this.ownerType === "guest") {
    if (!this.guestSessionId || this.userId) {
      throw new Error(
        "Guest conversations must set guestSessionId and leave userId null."
      );
    }
  } else if (!this.userId || this.guestSessionId) {
    throw new Error(
      "User conversations must set userId and leave guestSessionId null."
    );
  }
});

conversationSchema.index({ userId: 1, isArchived: 1, isPinned: -1, lastMessageAt: -1 });
conversationSchema.index({ ownerType: 1, userId: 1, isArchived: 1, isPinned: -1, lastMessageAt: -1 });
conversationSchema.index({ ownerType: 1, guestSessionId: 1 });
conversationSchema.index({ ownerType: 1, guestExpiresAt: 1 });
conversationSchema.index(
  { temporaryExpiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: { isTemporary: true },
  }
);
conversationSchema.index({ userId: 1, isTemporary: 1, isArchived: 1, lastMessageAt: -1 });
conversationSchema.index({ userId: 1, title: "text" });

export function toPublicConversation(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id || obj.id),
    ownerType: obj.ownerType || "user",
    title: obj.title,
    isPinned: Boolean(obj.isPinned),
    isArchived: Boolean(obj.isArchived),
    isTemporary: Boolean(obj.isTemporary),
    messageCount: obj.messageCount ?? 0,
    lastMessageAt: obj.lastMessageAt
      ? new Date(obj.lastMessageAt).toISOString()
      : new Date(obj.updatedAt || Date.now()).toISOString(),
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
}

export const Conversation =
  mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema);
export default Conversation;

import "server-only";
import mongoose from "mongoose";

const sharedConversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    messages: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    isRevoked: {
      type: Boolean,
      default: false,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

sharedConversationSchema.index({ expiresAt: 1 }, { sparse: true });

export function toPublicSharedSnapshot(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id || obj.id),
    conversationId: String(obj.conversationId),
    title: obj.title,
    messages: Array.isArray(obj.messages) ? obj.messages : [],
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    expiresAt: obj.expiresAt ? new Date(obj.expiresAt).toISOString() : null,
  };
}

export const SharedConversation =
  mongoose.models.SharedConversation ||
  mongoose.model("SharedConversation", sharedConversationSchema);

export default SharedConversation;

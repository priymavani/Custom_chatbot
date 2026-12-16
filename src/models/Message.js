import "server-only";
import mongoose from "mongoose";

const contentBlockSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    text: {
      type: String,
    },
    images: {
      type: [mongoose.Schema.Types.Mixed],
      default: undefined,
    },
    sources: {
      type: [mongoose.Schema.Types.Mixed],
      default: undefined,
    },
    attachments: {
      type: [mongoose.Schema.Types.Mixed],
      default: undefined,
    },
    document_sources: {
      type: [mongoose.Schema.Types.Mixed],
      default: undefined,
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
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
    isTemporary: {
      type: Boolean,
      default: false,
    },
    temporaryExpiresAt: {
      type: Date,
      default: null,
    },
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    content: {
      type: [contentBlockSchema],
      required: true,
      validate: {
        validator: (blocks) => Array.isArray(blocks) && blocks.length > 0,
        message: "Message must contain at least one content block.",
      },
    },
    plainText: {
      type: String,
      default: "",
      select: false,
    },
    sequence: {
      type: Number,
      required: true,
      min: 1,
    },
    requestId: {
      type: String,
      default: null,
      maxlength: 128,
    },
    replyToMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    status: {
      type: String,
      enum: ["pending", "streaming", "completed", "stopped", "failed"],
      default: "completed",
    },
    metadata: {
      provider: { type: String, default: null },
      model: { type: String, default: null },
      inputTokens: { type: Number, default: null },
      outputTokens: { type: Number, default: null },
      totalTokens: { type: Number, default: null },
      finishReason: { type: String, default: null },
      toolsUsed: { type: [String], default: [] },
      searchQueries: { type: [String], default: [] },
    },
  },
  {
    timestamps: true,
  }
);

messageSchema.pre("validate", function enforceSingleOwner() {
  if (this.ownerType === "guest") {
    if (!this.guestSessionId || this.userId) {
      throw new Error(
        "Guest messages must set guestSessionId and leave userId null."
      );
    }
  } else if (!this.userId || this.guestSessionId) {
    throw new Error(
      "User messages must set userId and leave guestSessionId null."
    );
  }
});

messageSchema.index({ conversationId: 1, sequence: 1 }, { unique: true });
messageSchema.index(
  { userId: 1, conversationId: 1, sequence: 1 },
  { partialFilterExpression: { userId: { $type: "objectId" } } }
);
messageSchema.index(
  { guestSessionId: 1, conversationId: 1, sequence: 1 },
  { partialFilterExpression: { guestSessionId: { $type: "objectId" } } }
);
messageSchema.index(
  { conversationId: 1, requestId: 1, role: 1 },
  {
    unique: true,
    partialFilterExpression: { requestId: { $type: "string" } },
  }
);
messageSchema.index({ ownerType: 1, guestExpiresAt: 1 });
messageSchema.index(
  { temporaryExpiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: { isTemporary: true },
  }
);
messageSchema.index({ plainText: "text" });

export function toPublicMessage(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  const meta = obj.metadata || {};
  return {
    id: String(obj._id || obj.id),
    conversationId: String(obj.conversationId),
    ownerType: obj.ownerType || "user",
    role: obj.role,
    content: Array.isArray(obj.content)
      ? obj.content.map((b) => ({
          type: b.type,
          ...(typeof b.text === "string" ? { text: b.text } : {}),
          ...(Array.isArray(b.images) ? { images: b.images } : {}),
          ...(Array.isArray(b.sources) ? { sources: b.sources } : {}),
          ...(b.data !== undefined ? { data: b.data } : {}),
        }))
      : [],
    sequence: obj.sequence,
    requestId: obj.requestId || null,
    replyToMessageId: obj.replyToMessageId ? String(obj.replyToMessageId) : null,
    status: obj.status,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
    metadata: {
      provider: meta.provider || null,
      model: meta.model || null,
      usage:
        meta.inputTokens !== null || meta.outputTokens !== null || meta.totalTokens !== null
          ? {
              inputTokens: meta.inputTokens ?? null,
              outputTokens: meta.outputTokens ?? null,
              totalTokens: meta.totalTokens ?? null,
            }
          : null,
      finishReason: meta.finishReason || null,
      toolsUsed: Array.isArray(meta.toolsUsed) ? meta.toolsUsed : [],
      searchQueries: Array.isArray(meta.searchQueries) ? meta.searchQueries : [],
    },
  };
}

export const Message = mongoose.models.Message || mongoose.model("Message", messageSchema);
export default Message;

import "server-only";
import mongoose from "mongoose";
import {
  MEMORY_CATEGORIES,
  MEMORY_SOURCES,
  MEMORY_STATUSES,
} from "@/config/memory.config";

const KEY_PATTERN = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

const memorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: MEMORY_CATEGORIES,
      required: true,
      default: "other",
    },
    key: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
      validate: {
        validator: (value) => KEY_PATTERN.test(value),
        message: "Memory key must use lowercase alphanumeric dot/underscore notation.",
      },
    },
    value: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 1000,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 400,
    },
    source: {
      type: String,
      enum: MEMORY_SOURCES,
      default: "automatic",
      required: true,
    },
    sourceConversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    sourceMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    importance: {
      type: Number,
      min: 0,
      max: 1,
      default: 0.7,
    },
    status: {
      type: String,
      enum: MEMORY_STATUSES,
      default: "active",
      required: true,
    },
    lastAccessedAt: {
      type: Date,
      default: null,
    },
    embedding: {
      type: [Number],
      default: undefined,
      select: false,
    },
    embeddingModel: {
      type: String,
      default: null,
      maxlength: 120,
    },
    embeddingDimensions: {
      type: Number,
      default: null,
      min: 1,
    },
    embeddingStatus: {
      type: String,
      enum: ["pending", "ready", "failed", "stale"],
      default: "pending",
    },
    embeddingUpdatedAt: {
      type: Date,
      default: null,
    },
    embeddingSourceHash: {
      type: String,
      default: null,
      maxlength: 128,
    },
  },
  {
    timestamps: true,
  }
);

memorySchema.index(
  { userId: 1, key: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "active" },
  }
);
memorySchema.index({ userId: 1, status: 1, category: 1, importance: -1, updatedAt: -1 });
memorySchema.index({ userId: 1, status: 1, updatedAt: -1 });
memorySchema.index({ userId: 1, key: "text", value: "text", description: "text" });

export function toPublicMemory(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id || obj.id),
    category: obj.category,
    key: obj.key,
    value: obj.value,
    description: obj.description,
    source: obj.source || "automatic",
    sourceConversationId: obj.sourceConversationId ? String(obj.sourceConversationId) : null,
    importance: typeof obj.importance === "number" ? obj.importance : 0.7,
    status: obj.status || "active",
    embeddingStatus: obj.embeddingStatus || "pending",
    lastAccessedAt: obj.lastAccessedAt ? new Date(obj.lastAccessedAt).toISOString() : null,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
}

export const Memory = mongoose.models.Memory || mongoose.model("Memory", memorySchema);
export default Memory;

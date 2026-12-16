import "server-only";
import mongoose from "mongoose";

export const USAGE_OPERATIONS = [
  "chat_generation",
  "memory_extraction",
  "conversation_summary",
  "document_summary",
  "web_search",
  "image_search",
  "local_embedding",
];

const usageLogSchema = new mongoose.Schema(
  {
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
    requestId: {
      type: String,
      default: null,
      maxlength: 128,
    },
    operation: {
      type: String,
      enum: USAGE_OPERATIONS,
      required: true,
    },
    provider: {
      type: String,
      default: "groq",
      maxlength: 48,
    },
    model: {
      type: String,
      default: null,
      maxlength: 128,
    },
    inputTokens: { type: Number, default: 0, min: 0 },
    outputTokens: { type: Number, default: 0, min: 0 },
    totalTokens: { type: Number, default: 0, min: 0 },
    searchRequests: { type: Number, default: 0, min: 0 },
    cacheHits: { type: Number, default: 0, min: 0 },
    durationMs: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["completed", "failed", "stopped"],
      default: "completed",
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

usageLogSchema.index({ createdAt: -1, operation: 1 });
usageLogSchema.index({ userId: 1, createdAt: -1 });
usageLogSchema.index({ expiresAt: 1 }, { sparse: true });

export const UsageLog =
  mongoose.models.UsageLog || mongoose.model("UsageLog", usageLogSchema);

export default UsageLog;

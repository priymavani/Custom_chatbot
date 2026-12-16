import "server-only";
import mongoose from "mongoose";

const traceToolSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 64 },
    durationMs: { type: Number, default: null },
    status: {
      type: String,
      enum: ["completed", "error", "skipped"],
      default: "completed",
    },
    cacheHit: { type: Boolean, default: false },
  },
  { _id: false }
);

const traceProvenanceSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        "saved_memory",
        "current_conversation",
        "conversation_summary",
        "historical_conversation",
        "web_search",
        "image_search",
      ],
      required: true,
    },
    label: { type: String, trim: true, maxlength: 160 },
    conversationId: { type: String, default: null },
    count: { type: Number, default: 1 },
  },
  { _id: false }
);

const executionTraceSchema = new mongoose.Schema(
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
      default: null,
    },
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    requestId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    isTemporary: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["completed", "stopped", "failed"],
      default: "completed",
      required: true,
    },
    timings: {
      totalMs: { type: Number, default: null },
      contextBuildMs: { type: Number, default: null },
      memoryRetrievalMs: { type: Number, default: null },
      historicalRetrievalMs: { type: Number, default: null },
      generationMs: { type: Number, default: null },
      firstTokenMs: { type: Number, default: null },
    },
    tokens: {
      estimatedInputTokens: { type: Number, default: null },
      actualInputTokens: { type: Number, default: null },
      actualOutputTokens: { type: Number, default: null },
      actualTotalTokens: { type: Number, default: null },
      auxiliaryTokens: { type: Number, default: 0 },
    },
    contextBreakdown: {
      systemTokens: { type: Number, default: 0 },
      memoryTokens: { type: Number, default: 0 },
      summaryTokens: { type: Number, default: 0 },
      recentHistoryTokens: { type: Number, default: 0 },
      retrievedHistoryTokens: { type: Number, default: 0 },
      toolTokens: { type: Number, default: 0 },
    },
    retrieval: {
      memoryCount: { type: Number, default: 0 },
      historicalChunkCount: { type: Number, default: 0 },
      summaryUsed: { type: Boolean, default: false },
      mode: { type: String, default: "hybrid" },
      cacheHits: { type: Number, default: 0 },
    },
    tools: {
      type: [traceToolSchema],
      default: [],
    },
    provenance: {
      type: [traceProvenanceSchema],
      default: [],
    },
    errorCode: {
      type: String,
      default: null,
      maxlength: 64,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

executionTraceSchema.index({ userId: 1, createdAt: -1 });
executionTraceSchema.index({ userId: 1, requestId: 1 }, { unique: true });
executionTraceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export function toPublicExecutionTrace(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id || obj.id),
    conversationId: obj.conversationId ? String(obj.conversationId) : null,
    messageId: obj.messageId ? String(obj.messageId) : null,
    requestId: obj.requestId,
    isTemporary: Boolean(obj.isTemporary),
    status: obj.status,
    timings: obj.timings || {},
    tokens: obj.tokens || {},
    contextBreakdown: obj.contextBreakdown || {},
    retrieval: obj.retrieval || {},
    tools: Array.isArray(obj.tools) ? obj.tools : [],
    provenance: Array.isArray(obj.provenance) ? obj.provenance : [],
    errorCode: obj.errorCode || null,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
  };
}

export const ExecutionTrace =
  mongoose.models.ExecutionTrace ||
  mongoose.model("ExecutionTrace", executionTraceSchema);
export default ExecutionTrace;

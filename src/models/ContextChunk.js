import "server-only";
import mongoose from "mongoose";

const contextChunkSchema = new mongoose.Schema(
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
    conversationTitle: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "Previous Chat",
    },
    messageIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    startSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    endSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 6000,
    },
    embedding: {
      type: [Number],
      default: undefined,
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
    sourceHash: {
      type: String,
      required: true,
      maxlength: 128,
    },
    sourceRevision: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    status: {
      type: String,
      enum: ["active", "invalidated"],
      default: "active",
      required: true,
    },
    estimatedTokenCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

contextChunkSchema.index(
  { userId: 1, conversationId: 1, startSequence: 1, endSequence: 1, sourceRevision: 1 },
  { unique: true }
);
contextChunkSchema.index({ userId: 1, status: 1, updatedAt: -1 });
contextChunkSchema.index({ userId: 1, text: "text" });

export const ContextChunk =
  mongoose.models.ContextChunk || mongoose.model("ContextChunk", contextChunkSchema);
export default ContextChunk;

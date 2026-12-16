import "server-only";
import mongoose from "mongoose";

const documentChunkSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    attachmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Attachment",
      required: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    text: {
      type: String,
      required: true,
      maxlength: 12000,
    },
    pageStart: {
      type: Number,
      default: null,
    },
    pageEnd: {
      type: Number,
      default: null,
    },
    sectionTitle: {
      type: String,
      default: null,
      maxlength: 255,
    },
    lineStart: {
      type: Number,
      default: null,
    },
    lineEnd: {
      type: Number,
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
      maxlength: 128,
    },
    embeddingStatus: {
      type: String,
      enum: ["pending", "ready", "failed", "skipped"],
      default: "pending",
    },
    estimatedTokenCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    sourceHash: {
      type: String,
      required: true,
      maxlength: 128,
    },
    isTemporary: {
      type: Boolean,
      default: false,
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

documentChunkSchema.index({ attachmentId: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index({ userId: 1, attachmentId: 1, chunkIndex: 1 });
documentChunkSchema.index({ userId: 1, conversationId: 1, attachmentId: 1 });
documentChunkSchema.index({ expiresAt: 1 }, { sparse: true });

export const DocumentChunk =
  mongoose.models.DocumentChunk || mongoose.model("DocumentChunk", documentChunkSchema);

export default DocumentChunk;

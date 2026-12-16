import "server-only";
import mongoose from "mongoose";

export const ATTACHMENT_STATUSES = [
  "uploaded",
  "processing",
  "ready",
  "failed",
  "deleting",
];

const attachmentSchema = new mongoose.Schema(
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
      index: true,
    },
    storageId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    extension: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 16,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    checksum: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    status: {
      type: String,
      enum: ATTACHMENT_STATUSES,
      default: "uploaded",
      required: true,
    },
    processingStage: {
      type: String,
      default: "uploaded",
      maxlength: 48,
    },
    pageCount: {
      type: Number,
      default: null,
      min: 0,
    },
    extractedCharacterCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    chunkCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isTruncated: {
      type: Boolean,
      default: false,
    },
    warnings: {
      type: [String],
      default: [],
    },
    csvSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    processingErrorCode: {
      type: String,
      default: null,
      maxlength: 64,
    },
    processingErrorMessage: {
      type: String,
      default: null,
      maxlength: 500,
    },
    processingStartedAt: {
      type: Date,
      default: null,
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

attachmentSchema.index({ userId: 1, createdAt: -1 });
attachmentSchema.index({ userId: 1, status: 1 });
attachmentSchema.index({ userId: 1, conversationId: 1, createdAt: 1 });
attachmentSchema.index({ status: 1, createdAt: 1 });
attachmentSchema.index({ expiresAt: 1 }, { sparse: true });

export function toPublicAttachment(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id || obj.id),
    userId: obj.userId ? String(obj.userId) : null,
    conversationId: obj.conversationId ? String(obj.conversationId) : null,
    originalName: obj.originalName,
    mimeType: obj.mimeType,
    extension: obj.extension,
    sizeBytes: obj.sizeBytes,
    checksum: obj.checksum,
    status: obj.status,
    processingStage: obj.processingStage || obj.status,
    pageCount: obj.pageCount ?? null,
    extractedCharacterCount: obj.extractedCharacterCount || 0,
    chunkCount: obj.chunkCount || 0,
    isTruncated: Boolean(obj.isTruncated),
    warnings: Array.isArray(obj.warnings) ? obj.warnings : [],
    csvSummary: obj.csvSummary || null,
    processingErrorCode: obj.processingErrorCode || null,
    processingErrorMessage: obj.processingErrorMessage || null,
    isTemporary: Boolean(obj.isTemporary),
    expiresAt: obj.expiresAt ? new Date(obj.expiresAt).toISOString() : null,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
}

export const Attachment =
  mongoose.models.Attachment || mongoose.model("Attachment", attachmentSchema);

export default Attachment;

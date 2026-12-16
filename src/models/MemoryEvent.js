import "server-only";
import mongoose from "mongoose";
import { MEMORY_EVENT_ACTIONS } from "@/config/memory.config";

const memoryEventSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    memoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Memory",
      default: null,
    },
    action: {
      type: String,
      enum: MEMORY_EVENT_ACTIONS,
      required: true,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 64,
      default: null,
    },
    key: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },
    source: {
      type: String,
      trim: true,
      maxlength: 32,
      default: null,
    },
    requestId: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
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

memoryEventSchema.index({ userId: 1, createdAt: -1 });
memoryEventSchema.index({ userId: 1, requestId: 1, key: 1, action: 1 }, { sparse: true });
memoryEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const MemoryEvent =
  mongoose.models.MemoryEvent || mongoose.model("MemoryEvent", memoryEventSchema);
export default MemoryEvent;

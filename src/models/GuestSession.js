import "server-only";
import mongoose from "mongoose";

const guestSessionSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    requestsUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    completedResponses: {
      type: Number,
      default: 0,
      min: 0,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    status: {
      type: String,
      enum: ["active", "exhausted", "migrated", "expired"],
      default: "active",
    },
    migratedToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    migratedAt: {
      type: Date,
      default: null,
    },
    lastAccessedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

guestSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
guestSessionSchema.index({ status: 1, expiresAt: 1 });

export const GuestSession =
  mongoose.models.GuestSession || mongoose.model("GuestSession", guestSessionSchema);
export default GuestSession;

import "server-only";
import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true,
  },
  userAgent: {
    type: String,
    default: null,
    maxlength: 300,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  lastAccessedAt: {
    type: Date,
    default: Date.now,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// MongoDB TTL index removes expired sessions asynchronously; auth validation
// also checks `expiresAt > new Date()` explicitly on every request.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.models.Session || mongoose.model("Session", sessionSchema);
export default Session;

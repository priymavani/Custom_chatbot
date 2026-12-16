import "server-only";
import mongoose from "mongoose";

const summaryBodySchema = new mongoose.Schema(
  {
    overview: { type: String, trim: true, maxlength: 1500, default: "" },
    decisions: { type: [String], default: [] },
    requirements: { type: [String], default: [] },
    unresolvedTasks: { type: [String], default: [] },
    relevantFacts: { type: [String], default: [] },
  },
  { _id: false }
);

const conversationSummarySchema = new mongoose.Schema(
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
    summary: {
      type: summaryBodySchema,
      required: true,
      default: () => ({}),
    },
    coveredFromSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    coveredThroughSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    coveredMessageIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    sourceRevision: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    estimatedTokenCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ["active", "invalidated"],
      default: "active",
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

conversationSummarySchema.index(
  { conversationId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "active" },
  }
);
conversationSummarySchema.index({ userId: 1, conversationId: 1, version: -1 });

export const ConversationSummary =
  mongoose.models.ConversationSummary ||
  mongoose.model("ConversationSummary", conversationSummarySchema);
export default ConversationSummary;

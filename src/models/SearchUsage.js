import "server-only";
import mongoose from "mongoose";

const searchUsageSchema = new mongoose.Schema(
  {
    periodKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 16,
    },
    scope: {
      type: String,
      enum: ["global", "user"],
      default: "global",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    limit: {
      type: Number,
      default: 250,
      min: 0,
    },
    reservedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    webSearches: {
      type: Number,
      default: 0,
      min: 0,
    },
    imageSearches: {
      type: Number,
      default: 0,
      min: 0,
    },
    cacheHits: {
      type: Number,
      default: 0,
      min: 0,
    },
    successfulSearches: {
      type: Number,
      default: 0,
      min: 0,
    },
    failedSearches: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastSearchAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

searchUsageSchema.index({ periodKey: 1, scope: 1, userId: 1 }, { unique: true });

const SearchUsage =
  mongoose.models.SearchUsage || mongoose.model("SearchUsage", searchUsageSchema);

export default SearchUsage;

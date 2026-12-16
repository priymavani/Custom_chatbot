import "server-only";
import mongoose from "mongoose";

const searchCacheSchema = new mongoose.Schema(
  {
    cacheKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 256,
    },
    engine: {
      type: String,
      enum: ["google", "google_images"],
      required: true,
    },
    query: {
      type: String,
      required: true,
      trim: true,
      maxlength: 400,
    },
    parameters: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    results: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    hitCount: {
      type: Number,
      default: 0,
      min: 0,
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

searchCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
searchCacheSchema.index({ engine: 1, expiresAt: 1 });

const SearchCache =
  mongoose.models.SearchCache || mongoose.model("SearchCache", searchCacheSchema);

export default SearchCache;

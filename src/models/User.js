import "server-only";
import mongoose from "mongoose";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required."],
      trim: true,
      minlength: [2, "Name must be at least 2 characters."],
      maxlength: [80, "Name must be 80 characters or fewer."],
    },
    email: {
      type: String,
      required: [true, "Email is required."],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [254, "Email must be 254 characters or fewer."],
      validate: {
        validator: (value) => EMAIL_REGEX.test(value),
        message: "Please provide a valid email address.",
      },
    },
    passwordHash: {
      type: String,
      required: [true, "Password hash is required."],
      select: false,
    },
    avatarUrl: {
      type: String,
      default: null,
      maxlength: 500,
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
      required: true,
    },
    accountStatus: {
      type: String,
      enum: ["active", "suspended"],
      default: "active",
      required: true,
    },
    limitsOverride: {
      dailyAiRequestLimit: { type: Number, default: null, min: 1 },
      dailySearchLimit: { type: Number, default: null, min: 0 },
    },
    preferences: {
      theme: {
        type: String,
        enum: ["light", "dark", "system"],
        default: "system",
      },
      preferredLanguage: {
        type: String,
        trim: true,
        maxlength: 32,
        default: "en",
      },
      memoryEnabled: {
        type: Boolean,
        default: true,
      },
      automaticMemoryEnabled: {
        type: Boolean,
        default: true,
      },
      crossChatHistoryEnabled: {
        type: Boolean,
        default: false,
      },
      customInstructions: {
        type: String,
        trim: true,
        maxlength: 1500,
        default: "",
      },
      responseStyle: {
        type: String,
        enum: ["balanced", "concise", "detailed", "technical"],
        default: "balanced",
      },
      applyCustomInstructionsInTemp: {
        type: Boolean,
        default: false,
      },
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export function toPublicUser(user) {
  if (!user) return null;
  const obj = typeof user.toObject === "function" ? user.toObject() : user;

  return {
    id: String(obj._id || obj.id),
    name: obj.name,
    email: obj.email,
    avatarUrl: obj.avatarUrl || null,
    role: obj.role === "admin" ? "admin" : "user",
    accountStatus: obj.accountStatus === "suspended" ? "suspended" : "active",
    preferences: {
      theme: obj.preferences?.theme || "system",
      preferredLanguage: obj.preferences?.preferredLanguage || "en",
      memoryEnabled: obj.preferences?.memoryEnabled !== false,
      automaticMemoryEnabled: obj.preferences?.automaticMemoryEnabled !== false,
      crossChatHistoryEnabled: Boolean(obj.preferences?.crossChatHistoryEnabled),
      customInstructions: obj.preferences?.customInstructions || "",
      responseStyle: obj.preferences?.responseStyle || "balanced",
      applyCustomInstructionsInTemp: Boolean(
        obj.preferences?.applyCustomInstructionsInTemp
      ),
    },
    lastLoginAt: obj.lastLoginAt ? new Date(obj.lastLoginAt).toISOString() : null,
    createdAt: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updatedAt: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
}

export const User = mongoose.models.User || mongoose.model("User", userSchema);
export default User;

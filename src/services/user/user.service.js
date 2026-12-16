import "server-only";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import User, { toPublicUser } from "@/models/User";
import {
  parseWithSchema,
  updateProfileSchema,
  updateSettingsSchema,
} from "@/validations/auth.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export async function getUserProfile(userId) {
  await connectToDatabase();
  const user = await User.findById(toObjectId(userId, "userId"));
  if (!user) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }
  return toPublicUser(user);
}

export async function updateUserProfile(userId, payload) {
  const input = parseWithSchema(updateProfileSchema, payload);
  await connectToDatabase();

  const updates = {};
  if (input.name !== undefined) {
    updates.name = input.name;
  }
  if (input.avatarUrl !== undefined) {
    updates.avatarUrl = input.avatarUrl;
  }

  const updated = await User.findByIdAndUpdate(
    toObjectId(userId, "userId"),
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  return toPublicUser(updated);
}

export async function getUserSettings(userId) {
  const profile = await getUserProfile(userId);
  return profile.preferences;
}

export async function updateUserSettings(userId, payload) {
  const input = parseWithSchema(updateSettingsSchema, payload);
  await connectToDatabase();

  const updates = {};
  if (input.theme !== undefined) {
    updates["preferences.theme"] = input.theme;
  }
  if (input.preferredLanguage !== undefined) {
    updates["preferences.preferredLanguage"] = input.preferredLanguage;
  }
  if (input.memoryEnabled !== undefined) {
    updates["preferences.memoryEnabled"] = input.memoryEnabled;
  }
  if (input.automaticMemoryEnabled !== undefined) {
    updates["preferences.automaticMemoryEnabled"] = input.automaticMemoryEnabled;
  }
  if (input.crossChatHistoryEnabled !== undefined) {
    updates["preferences.crossChatHistoryEnabled"] = input.crossChatHistoryEnabled;
  }
  if (input.customInstructions !== undefined) {
    updates["preferences.customInstructions"] = input.customInstructions;
  }
  if (input.responseStyle !== undefined) {
    updates["preferences.responseStyle"] = input.responseStyle;
  }
  if (input.applyCustomInstructionsInTemp !== undefined) {
    updates["preferences.applyCustomInstructionsInTemp"] =
      input.applyCustomInstructionsInTemp;
  }

  const updated = await User.findByIdAndUpdate(
    toObjectId(userId, "userId"),
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  return toPublicUser(updated).preferences;
}

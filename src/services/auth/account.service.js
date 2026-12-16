import "server-only";
import { z } from "zod";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import Attachment from "@/models/Attachment";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import ConversationSummary from "@/models/ConversationSummary";
import DocumentChunk from "@/models/DocumentChunk";
import ExecutionTrace from "@/models/ExecutionTrace";
import Feedback from "@/models/Feedback";
import Memory from "@/models/Memory";
import MemoryEvent from "@/models/MemoryEvent";
import Message from "@/models/Message";
import Session from "@/models/Session";
import SharedConversation from "@/models/SharedConversation";
import UsageLog from "@/models/UsageLog";
import User from "@/models/User";
import { hashPassword, verifyPassword } from "@/services/auth/password.service";
import { revokeAllUserSessions } from "@/services/auth/session.service";
import { deleteAttachmentBinary } from "@/services/storage/storage.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import { MAX_BCRYPT_PASSWORD_BYTES, parseWithSchema } from "@/validations/auth.validation";

function hasSafePasswordBytes(password) {
  return Buffer.byteLength(String(password || ""), "utf8") <= MAX_BCRYPT_PASSWORD_BYTES;
}

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters.")
      .refine(
        hasSafePasswordBytes,
        `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`
      ),
    confirmNewPassword: z.string().min(1, "Please confirm your new password."),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: "New password confirmation does not match.",
    path: ["confirmNewPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "New password must differ from current password.",
    path: ["newPassword"],
  });

const deleteAccountSchema = z
  .object({
    password: z.string().min(1, "Current password is required to delete your account."),
    confirmation: z.literal("DELETE MY ACCOUNT", {
      error: 'Type "DELETE MY ACCOUNT" exactly to confirm account deletion.',
    }),
  })
  .strict();

export async function changeUserPassword(
  userId,
  payload,
  { currentSessionId = null } = {}
) {
  const input = parseWithSchema(changePasswordSchema, payload);
  await connectToDatabase();

  const user = await User.findById(toObjectId(userId, "userId")).select("+passwordHash");
  if (!user) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, "Current password is incorrect.", {
      status: 401,
    });
  }

  user.passwordHash = await hashPassword(input.newPassword);
  await user.save();

  // Revoke all other active sessions across devices after password rotation
  const revokedOtherSessions = await revokeAllUserSessions(user._id, {
    exceptSessionId: currentSessionId,
  });

  return {
    changed: true,
    revokedOtherSessions,
  };
}

export async function listUserActiveSessions(userId, currentSessionId = null) {
  await connectToDatabase();
  const docs = await Session.find({
    userId: toObjectId(userId, "userId"),
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastAccessedAt: -1 })
    .limit(20)
    .lean();

  return docs.map((s) => ({
    id: String(s._id),
    userAgent: s.userAgent || "Unknown device",
    lastAccessedAt: s.lastAccessedAt ? new Date(s.lastAccessedAt).toISOString() : null,
    createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : null,
    expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : null,
    isCurrent: currentSessionId ? String(s._id) === String(currentSessionId) : false,
  }));
}

export async function revokeSpecificUserSession(userId, sessionId) {
  await connectToDatabase();
  const res = await Session.deleteOne({
    _id: toObjectId(sessionId, "sessionId"),
    userId: toObjectId(userId, "userId"),
  });
  return { deleted: (res.deletedCount || 0) > 0 };
}

export async function deleteUserAccountCompletely(
  userId,
  payload,
  { storageRemove = deleteAttachmentBinary } = {}
) {
  const input = parseWithSchema(deleteAccountSchema, payload);
  await connectToDatabase();
  const userObjId = toObjectId(userId, "userId");

  const user = await User.findById(userObjId).select("+passwordHash");
  if (!user) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Account not found.", { status: 404 });
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, "Incorrect password.", {
      status: 401,
    });
  }

  // Prevent locking out platform if this is the sole active admin
  if (user.role === "admin" && user.accountStatus === "active") {
    const otherAdmins = await User.countDocuments({
      _id: { $ne: userObjId },
      role: "admin",
      accountStatus: "active",
    });
    if (otherAdmins === 0) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        "Cannot delete the sole active administrator account without another administrator.",
        { status: 409 }
      );
    }
  }

  // Revoke all sessions immediately & mark user attachments deleting to prevent background resurrection
  await Session.deleteMany({ userId: userObjId });
  const attachments = await Attachment.find({ userId: userObjId }).lean();
  if (attachments.length > 0) {
    await Attachment.updateMany(
      { userId: userObjId },
      { $set: { status: "deleting", processingStage: "deleting" } }
    );
    for (const att of attachments) {
      await storageRemove(att.storageId).catch(() => {});
    }
  }

  await Promise.all([
    DocumentChunk.deleteMany({ userId: userObjId }),
    Attachment.deleteMany({ userId: userObjId }),
    ContextChunk.deleteMany({ userId: userObjId }),
    ConversationSummary.deleteMany({ userId: userObjId }),
    ExecutionTrace.deleteMany({ userId: userObjId }),
    Feedback.deleteMany({ userId: userObjId }),
    SharedConversation.deleteMany({ userId: userObjId }),
    MemoryEvent.deleteMany({ userId: userObjId }),
    Memory.deleteMany({ userId: userObjId }),
    Message.deleteMany({ userId: userObjId }),
    Conversation.deleteMany({ userId: userObjId }),
    UsageLog.deleteMany({ userId: userObjId }),
  ]);

  await User.deleteOne({ _id: userObjId });

  return { deleted: true, userId: String(userObjId) };
}

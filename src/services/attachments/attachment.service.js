import "server-only";
import { getAttachmentConfig } from "@/config/attachment.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Attachment, { toPublicAttachment } from "@/models/Attachment";
import { validateUploadedFile } from "@/services/attachments/attachmentValidation.service";
import {
  deleteAttachmentBinary,
  loadAttachmentBinary,
  openAttachmentDownloadStream,
  saveAttachmentBinary,
} from "@/services/storage/storage.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export async function getUserStorageUsageBytes(userId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const rows = await Attachment.aggregate([
    {
      $match: {
        userId: userObjectId,
        status: { $ne: "deleting" },
      },
    },
    {
      $group: {
        _id: null,
        totalBytes: { $sum: "$sizeBytes" },
        count: { $sum: 1 },
      },
    },
  ]);

  return {
    totalBytes: rows[0]?.totalBytes || 0,
    count: rows[0]?.count || 0,
  };
}

export async function uploadUserAttachment({
  userId,
  conversationId = null,
  filename,
  mimeType = "",
  buffer,
  isTemporary = false,
  signal,
  config = getAttachmentConfig(),
  storage = {
    save: saveAttachmentBinary,
    remove: deleteAttachmentBinary,
  },
}) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const validated = validateUploadedFile({ filename, mimeType, buffer }, config);

  let convObjectId = null;
  if (conversationId) {
    if (!isValidObjectId(conversationId)) {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid conversationId format.", {
        status: 400,
      });
    }
    convObjectId = toObjectId(conversationId, "conversationId");
  }

  const usage = await getUserStorageUsageBytes(userId);
  if (usage.totalBytes + validated.sizeBytes > config.maxStorageBytesPerUser) {
    throw new AppError(
      ERROR_CODES.STORAGE_QUOTA_EXCEEDED,
      `Storage quota exceeded (${config.maxStorageMbPerUser} MB limit per account). Delete older files before uploading more.`,
      { status: 413, retryable: false }
    );
  }

  const { storageId } = await storage.save(buffer, {
    filename: validated.originalName,
    contentType: validated.mimeType,
    metadata: {
      userId: String(userObjectId),
      checksum: validated.checksum,
      isTemporary: Boolean(isTemporary),
    },
    signal,
  });

  const expiresAt = isTemporary
    ? new Date(Date.now() + 24 * 60 * 60 * 1000)
    : new Date(Date.now() + config.abandonedUploadTtlHours * 60 * 60 * 1000);

  try {
    const doc = await Attachment.create({
      userId: userObjectId,
      conversationId: convObjectId,
      storageId,
      originalName: validated.originalName,
      mimeType: validated.mimeType,
      extension: validated.extension,
      sizeBytes: validated.sizeBytes,
      checksum: validated.checksum,
      status: "uploaded",
      processingStage: "uploaded",
      isTemporary: Boolean(isTemporary),
      expiresAt,
    });

    return toPublicAttachment(doc);
  } catch (err) {
    await storage.remove(storageId).catch(() => {});
    throw err;
  }
}

export async function getOwnedAttachmentDoc(userId, attachmentId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  if (!isValidObjectId(attachmentId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid attachment identifier.", {
      status: 400,
    });
  }
  const doc = await Attachment.findOne({
    _id: toObjectId(attachmentId, "attachmentId"),
    userId: userObjectId,
    status: { $ne: "deleting" },
  });

  if (!doc) {
    throw new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, "Attachment not found.", {
      status: 404,
    });
  }
  return doc;
}

export async function getOwnedAttachment(userId, attachmentId) {
  const doc = await getOwnedAttachmentDoc(userId, attachmentId);
  return toPublicAttachment(doc);
}

export async function getOwnedAttachmentsByIds(userId, attachmentIds = []) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) return [];
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const validIds = [];
  for (const id of attachmentIds) {
    if (!isValidObjectId(id)) {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid attachmentId format.", {
        status: 400,
      });
    }
    validIds.push(toObjectId(id, "attachmentId"));
  }

  const docs = await Attachment.find({
    _id: { $in: validIds },
    userId: userObjectId,
    status: { $ne: "deleting" },
  });

  if (docs.length !== validIds.length) {
    throw new AppError(
      ERROR_CODES.ATTACHMENT_NOT_FOUND,
      "One or more attachments were not found or belong to another account.",
      { status: 404 }
    );
  }

  return docs;
}

export async function attachFilesToConversation(userId, attachmentIds = [], conversationId) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0 || !conversationId) {
    return;
  }
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");
  const objectIds = attachmentIds.map((id) => toObjectId(id, "attachmentId"));

  // Persist associated attachments beyond abandoned-upload expiry unless temporary
  await Attachment.updateMany(
    {
      _id: { $in: objectIds },
      userId: userObjectId,
      isTemporary: false,
    },
    {
      $set: { conversationId: convObjectId, expiresAt: null },
    }
  );
  await Attachment.updateMany(
    {
      _id: { $in: objectIds },
      userId: userObjectId,
      isTemporary: true,
    },
    {
      $set: { conversationId: convObjectId },
    }
  );
}

export async function downloadOwnedAttachment(userId, attachmentId) {
  const doc = await getOwnedAttachmentDoc(userId, attachmentId);
  const stream = await openAttachmentDownloadStream(doc.storageId);
  return {
    attachment: toPublicAttachment(doc),
    stream,
  };
}

export async function readOwnedAttachmentBuffer(userId, attachmentId, { maxBytes, signal } = {}) {
  const doc = await getOwnedAttachmentDoc(userId, attachmentId);
  const buffer = await loadAttachmentBinary(doc.storageId, { maxBytes, signal });
  return {
    attachment: doc,
    buffer,
  };
}

export async function deleteOwnedAttachment(
  userId,
  attachmentId,
  { storageRemove = deleteAttachmentBinary } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  if (!isValidObjectId(attachmentId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid attachment identifier.", {
      status: 400,
    });
  }
  const attObjectId = toObjectId(attachmentId, "attachmentId");

  const doc = await Attachment.findOneAndUpdate(
    { _id: attObjectId, userId: userObjectId },
    { $set: { status: "deleting", processingStage: "deleting" } },
    { returnDocument: "before" }
  );

  if (!doc) {
    throw new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, "Attachment not found.", {
      status: 404,
    });
  }

  const DocumentChunk = (await import("@/models/DocumentChunk")).default;
  await DocumentChunk.deleteMany({ attachmentId: attObjectId, userId: userObjectId });
  await storageRemove(doc.storageId).catch(() => {});
  await Attachment.deleteOne({ _id: attObjectId, userId: userObjectId });

  return { deleted: true, id: String(attObjectId) };
}

export async function deleteConversationAttachments(
  userId,
  conversationId,
  { storageRemove = deleteAttachmentBinary } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const docs = await Attachment.find({
    userId: userObjectId,
    conversationId: convObjectId,
  }).lean();

  if (docs.length === 0) return 0;

  const ids = docs.map((d) => d._id);
  await Attachment.updateMany(
    { _id: { $in: ids }, userId: userObjectId },
    { $set: { status: "deleting", processingStage: "deleting" } }
  );

  const DocumentChunk = (await import("@/models/DocumentChunk")).default;
  await DocumentChunk.deleteMany({
    userId: userObjectId,
    $or: [{ conversationId: convObjectId }, { attachmentId: { $in: ids } }],
  });

  for (const doc of docs) {
    await storageRemove(doc.storageId).catch(() => {});
  }

  await Attachment.deleteMany({ _id: { $in: ids }, userId: userObjectId });
  return docs.length;
}

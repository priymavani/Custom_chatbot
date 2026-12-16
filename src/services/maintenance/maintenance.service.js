import "server-only";
import { getAttachmentConfig } from "@/config/attachment.config";
import { connectToDatabase } from "@/lib/mongodb";
import Attachment from "@/models/Attachment";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import ConversationSummary from "@/models/ConversationSummary";
import DocumentChunk from "@/models/DocumentChunk";
import ExecutionTrace from "@/models/ExecutionTrace";
import GuestSession from "@/models/GuestSession";
import Message from "@/models/Message";
import Session from "@/models/Session";
import SharedConversation from "@/models/SharedConversation";
import UsageLog from "@/models/UsageLog";
import {
  deleteAttachmentBinary,
  listOldStorageFileIds,
} from "@/services/storage/storage.service";

/**
 * Runs idempotent cleanup across expired sessions, temporary chats, abandoned uploads,
 * stale processing jobs/locks, orphaned chunks, and unreferenced GridFS binaries.
 */
export async function runMaintenanceCleanup({
  now = new Date(),
  storageRemove = deleteAttachmentBinary,
  listOldGridFs = listOldStorageFileIds,
  attachmentConfig = getAttachmentConfig(),
} = {}) {
  await connectToDatabase();

  const summary = {
    expiredSessionsDeleted: 0,
    expiredGuestSessionsDeleted: 0,
    expiredGuestConversationsDeleted: 0,
    expiredTemporaryConversationsDeleted: 0,
    expiredTracesDeleted: 0,
    expiredUsageLogsDeleted: 0,
    expiredSharesDeleted: 0,
    staleLocksCleared: 0,
    staleProcessingRecovered: 0,
    abandonedAttachmentsDeleted: 0,
    orphanedChunksDeleted: 0,
    orphanedGridFsDeleted: 0,
  };

  // 1. Expired auth sessions
  const sessRes = await Session.deleteMany({ expiresAt: { $lte: now } });
  summary.expiredSessionsDeleted = sessRes.deletedCount || 0;

  // 2. Expired guest sessions & non-migrated guest conversations/messages
  const expiredGuestSessions = await GuestSession.find({
    expiresAt: { $lte: now },
  })
    .select("_id")
    .limit(500)
    .lean();

  if (expiredGuestSessions.length > 0) {
    const expiredGuestIds = expiredGuestSessions.map((g) => g._id);
    const guestConvs = await Conversation.find({
      ownerType: "guest",
      guestSessionId: { $in: expiredGuestIds },
    })
      .select("_id")
      .lean();
    const guestConvIds = guestConvs.map((c) => c._id);

    if (guestConvIds.length > 0) {
      await Message.deleteMany({ ownerType: "guest", conversationId: { $in: guestConvIds } });
      const convDel = await Conversation.deleteMany({ _id: { $in: guestConvIds } });
      summary.expiredGuestConversationsDeleted = convDel.deletedCount || 0;
    }
    const gDel = await GuestSession.deleteMany({ _id: { $in: expiredGuestIds } });
    summary.expiredGuestSessionsDeleted = gDel.deletedCount || 0;
  }

  // Also catch guest conversations whose guestExpiresAt lapsed after TTL cleanup
  const orphanGuestConvs = await Conversation.find({
    ownerType: "guest",
    guestExpiresAt: { $ne: null, $lte: now },
  })
    .select("_id")
    .limit(500)
    .lean();
  if (orphanGuestConvs.length > 0) {
    const ids = orphanGuestConvs.map((c) => c._id);
    await Message.deleteMany({ ownerType: "guest", conversationId: { $in: ids } });
    const res = await Conversation.deleteMany({ _id: { $in: ids } });
    summary.expiredGuestConversationsDeleted += res.deletedCount || 0;
  }

  // 3. Expired Temporary Chats & derived data
  const expiredTempConvs = await Conversation.find({
    isTemporary: true,
    temporaryExpiresAt: { $ne: null, $lte: now },
  })
    .select("_id")
    .limit(500)
    .lean();

  if (expiredTempConvs.length > 0) {
    const tempIds = expiredTempConvs.map((c) => c._id);
    const tempAtts = await Attachment.find({ conversationId: { $in: tempIds } }).lean();
    for (const att of tempAtts) {
      await storageRemove(att.storageId).catch(() => {});
    }
    await Promise.all([
      DocumentChunk.deleteMany({ conversationId: { $in: tempIds } }),
      Attachment.deleteMany({ conversationId: { $in: tempIds } }),
      ContextChunk.deleteMany({ conversationId: { $in: tempIds } }),
      ConversationSummary.deleteMany({ conversationId: { $in: tempIds } }),
      Message.deleteMany({ conversationId: { $in: tempIds } }),
    ]);
    const tRes = await Conversation.deleteMany({ _id: { $in: tempIds } });
    summary.expiredTemporaryConversationsDeleted = tRes.deletedCount || 0;
  }

  // 4. Expired telemetry & shared links
  const [traceRes, usageRes, shareRes] = await Promise.all([
    ExecutionTrace.deleteMany({ expiresAt: { $ne: null, $lte: now } }),
    UsageLog.deleteMany({ expiresAt: { $ne: null, $lte: now } }),
    SharedConversation.deleteMany({
      $or: [
        { expiresAt: { $ne: null, $lte: now } },
        {
          isRevoked: true,
          revokedAt: { $lte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
        },
      ],
    }),
  ]);
  summary.expiredTracesDeleted = traceRes.deletedCount || 0;
  summary.expiredUsageLogsDeleted = usageRes.deletedCount || 0;
  summary.expiredSharesDeleted = shareRes.deletedCount || 0;

  // 5. Clear expired conversation generation locks
  const lockRes = await Conversation.updateMany(
    { "activeLock.expiresAt": { $ne: null, $lte: now } },
    { $set: { activeLock: null } }
  );
  summary.staleLocksCleared = lockRes.modifiedCount || 0;

  // 6. Recover stale processing jobs (> 2x configured timeout)
  const staleProcCutoff = new Date(
    now.getTime() - Math.max(120000, (attachmentConfig.documentProcessingTimeoutMs || 30000) * 3)
  );
  const procRes = await Attachment.updateMany(
    {
      status: "processing",
      processingStartedAt: { $ne: null, $lte: staleProcCutoff },
    },
    {
      $set: {
        status: "failed",
        processingStage: "failed",
        processingErrorCode: "DOCUMENT_TIMEOUT",
        processingErrorMessage: "Stale processing job recovered by maintenance.",
        processingStartedAt: null,
      },
    }
  );
  summary.staleProcessingRecovered = procRes.modifiedCount || 0;

  // 7. Delete abandoned unattached uploads or expired temporary/failed attachments
  const abandoned = await Attachment.find({
    $or: [
      { expiresAt: { $ne: null, $lte: now } },
      {
        status: "failed",
        conversationId: null,
        updatedAt: { $lte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
      {
        status: "deleting",
        updatedAt: { $lte: new Date(now.getTime() - 60 * 60 * 1000) },
      },
    ],
  })
    .limit(200)
    .lean();

  if (abandoned.length > 0) {
    const attIds = abandoned.map((a) => a._id);
    await DocumentChunk.deleteMany({ attachmentId: { $in: attIds } });
    for (const att of abandoned) {
      await storageRemove(att.storageId).catch(() => {});
    }
    const attDel = await Attachment.deleteMany({ _id: { $in: attIds } });
    summary.abandonedAttachmentsDeleted = attDel.deletedCount || 0;
  }

  // 8. Delete orphaned DocumentChunks missing a valid Attachment
  const existingAttIds = new Set(
    (await Attachment.find({}).select("_id").lean()).map((a) => String(a._id))
  );
  const chunkAttRefs = await DocumentChunk.distinct("attachmentId");
  const orphanAttIds = chunkAttRefs.filter((id) => !existingAttIds.has(String(id)));
  if (orphanAttIds.length > 0) {
    const chunkDel = await DocumentChunk.deleteMany({ attachmentId: { $in: orphanAttIds } });
    summary.orphanedChunksDeleted = chunkDel.deletedCount || 0;
  }

  // 9. Clean orphaned GridFS binaries older than 1 hour with no referencing Attachment
  const gridCutoff = new Date(now.getTime() - 60 * 60 * 1000);
  const oldStorageIds = await listOldGridFs(gridCutoff, { limit: 200 }).catch(() => []);
  if (oldStorageIds.length > 0) {
    const referencedStorageIds = new Set(
      (await Attachment.find({}).select("storageId").lean()).map((a) => String(a.storageId))
    );
    for (const storageId of oldStorageIds) {
      if (!referencedStorageIds.has(String(storageId))) {
        const removed = await storageRemove(storageId).catch(() => false);
        if (removed) summary.orphanedGridFsDeleted += 1;
      }
    }
  }

  return summary;
}

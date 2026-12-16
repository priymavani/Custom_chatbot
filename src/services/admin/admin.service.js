import "server-only";
import mongoose from "mongoose";
import { getAiConfig } from "@/config/ai.config";
import { getAttachmentConfig, getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { getContextConfig } from "@/config/context.config";
import { getSearchConfig } from "@/config/search.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import AdminAuditLog from "@/models/AdminAuditLog";
import Attachment from "@/models/Attachment";
import Conversation from "@/models/Conversation";
import GuestSession from "@/models/GuestSession";
import Memory from "@/models/Memory";
import Message from "@/models/Message";
import Session from "@/models/Session";
import UsageLog from "@/models/UsageLog";
import User, { toPublicUser } from "@/models/User";
import { revokeAllUserSessions } from "@/services/auth/session.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildDateRangeFilter(fromDate, toDate) {
  const filter = {};
  if (fromDate) {
    const start = new Date(fromDate);
    if (!Number.isNaN(start.getTime())) filter.$gte = start;
  }
  if (toDate) {
    const end = new Date(toDate);
    if (!Number.isNaN(end.getTime())) filter.$lte = end;
  }
  return Object.keys(filter).length > 0 ? { createdAt: filter } : {};
}

export async function getAdminOverviewMetrics({ fromDate = null, toDate = null } = {}) {
  await connectToDatabase();
  const dateFilter = buildDateRangeFilter(fromDate, toDate);

  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    activeSessions,
    guestSessions,
    conversationCount,
    messageCount,
    memoryCount,
    attachmentStats,
    usageAgg,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ accountStatus: "active" }),
    User.countDocuments({ accountStatus: "suspended" }),
    Session.countDocuments({ expiresAt: { $gt: new Date() } }),
    GuestSession.countDocuments(dateFilter),
    Conversation.countDocuments(dateFilter),
    Message.countDocuments(dateFilter),
    Memory.countDocuments({ status: "active" }),
    Attachment.aggregate([
      { $match: { status: { $ne: "deleting" }, ...dateFilter } },
      {
        $group: {
          _id: null,
          documentCount: { $sum: 1 },
          storageBytes: { $sum: "$sizeBytes" },
        },
      },
    ]),
    UsageLog.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: null,
          totalOperations: { $sum: 1 },
          aiRequests: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$operation",
                    ["chat_generation", "memory_extraction", "conversation_summary", "document_summary"],
                  ],
                },
                1,
                0,
              ],
            },
          },
          failedRequests: {
            $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
          },
          inputTokens: { $sum: "$inputTokens" },
          outputTokens: { $sum: "$outputTokens" },
          totalTokens: { $sum: "$totalTokens" },
          searchRequests: { $sum: "$searchRequests" },
          cacheHits: { $sum: "$cacheHits" },
          avgDurationMs: { $avg: "$durationMs" },
        },
      },
    ]),
  ]);

  const usageSummary = usageAgg[0] || {};
  const docsSummary = attachmentStats[0] || {};

  return {
    users: {
      total: totalUsers,
      active: activeUsers,
      suspended: suspendedUsers,
      activeSessions,
    },
    guests: {
      sessions: guestSessions,
    },
    conversations: {
      total: conversationCount,
      messages: messageCount,
    },
    memories: {
      active: memoryCount,
    },
    documents: {
      count: docsSummary.documentCount || 0,
      storageBytes: docsSummary.storageBytes || 0,
    },
    usage: {
      totalOperations: usageSummary.totalOperations || 0,
      aiRequests: usageSummary.aiRequests || 0,
      failedRequests: usageSummary.failedRequests || 0,
      inputTokens: usageSummary.inputTokens || 0,
      outputTokens: usageSummary.outputTokens || 0,
      totalTokens: usageSummary.totalTokens || 0,
      searchRequests: usageSummary.searchRequests || 0,
      cacheHits: usageSummary.cacheHits || 0,
      avgDurationMs: usageSummary.avgDurationMs
        ? Math.round(usageSummary.avgDurationMs)
        : 0,
    },
  };
}

export async function listAdminUsers({
  search = "",
  status = "all",
  role = "all",
  page = 1,
  limit = 20,
} = {}) {
  await connectToDatabase();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const query = {};
  if (status === "active" || status === "suspended") {
    query.accountStatus = status;
  }
  if (role === "user" || role === "admin") {
    query.role = role;
  }
  if (search && String(search).trim()) {
    const regex = new RegExp(escapeRegex(String(search).trim()), "i");
    query.$or = [{ name: regex }, { email: regex }];
  }

  const [users, total] = await Promise.all([
    User.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    User.countDocuments(query),
  ]);

  const userIds = users.map((u) => u._id);

  const [usageStats, docStats] = userIds.length
    ? await Promise.all([
        UsageLog.aggregate([
          { $match: { userId: { $in: userIds } } },
          {
            $group: {
              _id: "$userId",
              requests: { $sum: 1 },
              totalTokens: { $sum: "$totalTokens" },
            },
          },
        ]),
        Attachment.aggregate([
          { $match: { userId: { $in: userIds }, status: { $ne: "deleting" } } },
          {
            $group: {
              _id: "$userId",
              documents: { $sum: 1 },
              storageBytes: { $sum: "$sizeBytes" },
            },
          },
        ]),
      ])
    : [[], []];

  const usageByUser = new Map(usageStats.map((u) => [String(u._id), u]));
  const docsByUser = new Map(docStats.map((d) => [String(d._id), d]));

  return {
    users: users.map((u) => {
      const pub = toPublicUser(u);
      const uStat = usageByUser.get(pub.id);
      const dStat = docsByUser.get(pub.id);
      return {
        ...pub,
        limitsOverride: u.limitsOverride || { dailyAiRequestLimit: null, dailySearchLimit: null },
        resourceUsage: {
          requests: uStat?.requests || 0,
          totalTokens: uStat?.totalTokens || 0,
          documents: dStat?.documents || 0,
          storageBytes: dStat?.storageBytes || 0,
        },
      };
    }),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function updateAdminUser(
  adminUserId,
  targetUserId,
  { accountStatus, role, limitsOverride } = {}
) {
  await connectToDatabase();
  if (!isValidObjectId(targetUserId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid userId.", { status: 400 });
  }

  const adminObjId = toObjectId(adminUserId, "adminUserId");
  const targetObjId = toObjectId(targetUserId, "targetUserId");

  const target = await User.findById(targetObjId);
  if (!target) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  const updates = {};
  let action = null;

  // Prevent removing or suspending the last remaining active administrator
  const willDeactivateAdmin =
    target.role === "admin" &&
    target.accountStatus === "active" &&
    ((role && role !== "admin") || accountStatus === "suspended");

  if (willDeactivateAdmin) {
    const otherActiveAdmins = await User.countDocuments({
      _id: { $ne: targetObjId },
      role: "admin",
      accountStatus: "active",
    });
    if (otherActiveAdmins === 0) {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        "Cannot suspend or demote the last active administrator account.",
        { status: 409 }
      );
    }
  }

  if (accountStatus === "suspended" || accountStatus === "active") {
    updates.accountStatus = accountStatus;
    action = accountStatus === "suspended" ? "user_suspended" : "user_reactivated";
  }

  if (role === "user" || role === "admin") {
    updates.role = role;
    action = action || (role === "admin" ? "user_role_promoted" : "user_role_demoted");
  }

  if (limitsOverride && typeof limitsOverride === "object") {
    if (limitsOverride.dailyAiRequestLimit !== undefined) {
      updates["limitsOverride.dailyAiRequestLimit"] =
        limitsOverride.dailyAiRequestLimit === null
          ? null
          : Math.max(1, Number(limitsOverride.dailyAiRequestLimit));
    }
    if (limitsOverride.dailySearchLimit !== undefined) {
      updates["limitsOverride.dailySearchLimit"] =
        limitsOverride.dailySearchLimit === null
          ? null
          : Math.max(0, Number(limitsOverride.dailySearchLimit));
    }
    action = action || "user_limits_updated";
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "No valid updates supplied.", {
      status: 400,
    });
  }

  const updated = await User.findByIdAndUpdate(
    targetObjId,
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );

  if (accountStatus === "suspended") {
    await revokeAllUserSessions(targetObjId);
  }

  await AdminAuditLog.create({
    adminUserId: adminObjId,
    action,
    targetUserId: targetObjId,
    metadata: updates,
  });

  return {
    ...toPublicUser(updated),
    limitsOverride: updated.limitsOverride || { dailyAiRequestLimit: null, dailySearchLimit: null },
  };
}

export async function listAdminUsage({
  fromDate = null,
  toDate = null,
  operation = null,
  page = 1,
  limit = 30,
} = {}) {
  await connectToDatabase();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const query = {
    ...buildDateRangeFilter(fromDate, toDate),
  };
  if (operation && operation !== "all") {
    query.operation = operation;
  }

  const [logs, total, byOperation] = await Promise.all([
    UsageLog.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    UsageLog.countDocuments(query),
    UsageLog.aggregate([
      { $match: query },
      {
        $group: {
          _id: "$operation",
          count: { $sum: 1 },
          totalTokens: { $sum: "$totalTokens" },
          avgDurationMs: { $avg: "$durationMs" },
        },
      },
      { $sort: { count: -1 } },
    ]),
  ]);

  return {
    logs: logs.map((l) => ({
      id: String(l._id),
      userId: l.userId ? String(l.userId) : null,
      guestSessionId: l.guestSessionId ? String(l.guestSessionId) : null,
      requestId: l.requestId || null,
      operation: l.operation,
      provider: l.provider,
      model: l.model,
      inputTokens: l.inputTokens || 0,
      outputTokens: l.outputTokens || 0,
      totalTokens: l.totalTokens || 0,
      searchRequests: l.searchRequests || 0,
      cacheHits: l.cacheHits || 0,
      durationMs: l.durationMs || 0,
      status: l.status,
      createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : null,
    })),
    byOperation,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getAdminSystemHealth() {
  const aiConfig = getAiConfig();
  const searchConfig = getSearchConfig();
  const attachmentConfig = getAttachmentConfig();
  const contextConfig = getContextConfig();
  const limitsConfig = getFeatureAndLimitsConfig();

  let dbConnected = false;
  try {
    await connectToDatabase();
    dbConnected = mongoose.connection.readyState === 1;
  } catch {
    dbConnected = false;
  }

  const mem = process.memoryUsage();
  return {
    status: dbConnected ? "healthy" : "degraded",
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memoryRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
    database: {
      connected: dbConnected,
    },
    providers: {
      groqConfigured: Boolean(aiConfig.apiKey),
      model: aiConfig.model,
      serpApiConfigured: Boolean(searchConfig.apiKey),
    },
    capabilities: {
      fileUploadEnabled: attachmentConfig.fileUploadEnabled,
      documentProcessingEnabled: attachmentConfig.documentProcessingEnabled,
      documentRagEnabled: attachmentConfig.documentRagEnabled,
      embeddingsEnabled: contextConfig.embeddingsEnabled,
      embeddingModel: contextConfig.embeddingModel,
      chatExportEnabled: limitsConfig.chatExportEnabled,
      chatSharingEnabled: limitsConfig.chatSharingEnabled,
      customInstructionsEnabled: limitsConfig.customInstructionsEnabled,
    },
    limits: {
      userDailyAiRequestLimit: limitsConfig.userDailyAiRequestLimit,
      userDailySearchLimit: limitsConfig.userDailySearchLimit,
      globalDailyAiRequestLimit: limitsConfig.globalDailyAiRequestLimit,
      fileMaxSizeMb: attachmentConfig.maxSizeMb,
      fileMaxStorageMbPerUser: attachmentConfig.maxStorageMbPerUser,
    },
  };
}

export async function listRecentAdminAuditLogs({ limit = 25 } = {}) {
  await connectToDatabase();
  const docs = await AdminAuditLog.find({})
    .sort({ createdAt: -1 })
    .limit(Math.min(100, limit))
    .lean();
  return docs.map((d) => ({
    id: String(d._id),
    adminUserId: String(d.adminUserId),
    action: d.action,
    targetUserId: d.targetUserId ? String(d.targetUserId) : null,
    metadata: d.metadata || {},
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
  }));
}

import "server-only";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import { getSearchConfig } from "@/config/search.config";
import SearchUsage from "@/models/SearchUsage";
import { reserveDailySearchQuota } from "@/services/usage/usage.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export function getCurrentPeriodKey(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

async function ensureUsageDoc({ periodKey, scope, userObjectId = null, limit }) {
  try {
    await SearchUsage.updateOne(
      { periodKey, scope, userId: userObjectId },
      {
        $setOnInsert: {
          periodKey,
          scope,
          userId: userObjectId,
          limit,
          reservedCount: 0,
          webSearches: 0,
          imageSearches: 0,
          cacheHits: 0,
          successfulSearches: 0,
          failedSearches: 0,
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }
  }
}

/**
 * Atomically reserves one external SerpAPI request against the configured
 * monthly global limit before calling the provider. Cache hits bypass this.
 */
export async function reserveSearchQuota({
  userId = null,
  searchType = "web",
  config = getSearchConfig(),
} = {}) {
  await connectToDatabase();
  if (userId) {
    const User = (await import("@/models/User")).default;
    const userDoc = await User.findById(userId).select("limitsOverride").lean().catch(() => null);
    await reserveDailySearchQuota({
      userId: String(userId),
      limitsOverride: userDoc?.limitsOverride || null,
    });
  }
  const periodKey = getCurrentPeriodKey();
  const monthlyLimit = config.monthlyLimit || 250;
  const typeField = searchType === "images" ? "imageSearches" : "webSearches";

  await ensureUsageDoc({
    periodKey,
    scope: "global",
    userObjectId: null,
    limit: monthlyLimit,
  });

  const now = new Date();
  const reserved = await SearchUsage.findOneAndUpdate(
    {
      periodKey,
      scope: "global",
      userId: null,
      reservedCount: { $lt: monthlyLimit },
    },
    {
      $inc: {
        reservedCount: 1,
        [typeField]: 1,
      },
      $set: {
        limit: monthlyLimit,
        lastSearchAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!reserved) {
    throw new AppError(
      ERROR_CODES.SEARCH_QUOTA_EXCEEDED,
      "Monthly search quota has been reached. NovaChat will answer without live web search.",
      { status: 429, retryable: false }
    );
  }

  let userObjectId = null;
  if (userId) {
    userObjectId = toObjectId(userId, "userId");
    await ensureUsageDoc({
      periodKey,
      scope: "user",
      userObjectId,
      limit: monthlyLimit,
    });
    await SearchUsage.updateOne(
      { periodKey, scope: "user", userId: userObjectId },
      {
        $inc: { reservedCount: 1, [typeField]: 1 },
        $set: { lastSearchAt: now },
      }
    ).catch(() => {});
  }

  return {
    periodKey,
    used: reserved.reservedCount,
    limit: monthlyLimit,
    remaining: Math.max(0, monthlyLimit - reserved.reservedCount),
    userObjectId,
  };
}

export async function recordSearchOutcome({
  userId = null,
  success = true,
  refundReservation = false,
  config = getSearchConfig(),
} = {}) {
  await connectToDatabase();
  if (userId) {
    const User = (await import("@/models/User")).default;
    const userDoc = await User.findById(userId).select("limitsOverride").lean().catch(() => null);
    await reserveDailySearchQuota({
      userId: String(userId),
      limitsOverride: userDoc?.limitsOverride || null,
    });
  }
  const periodKey = getCurrentPeriodKey();
  const incGlobal = success
    ? { successfulSearches: 1 }
    : {
        failedSearches: 1,
        ...(refundReservation ? { reservedCount: -1 } : {}),
      };

  await SearchUsage.updateOne(
    {
      periodKey,
      scope: "global",
      userId: null,
      ...(refundReservation && !success ? { reservedCount: { $gt: 0 } } : {}),
    },
    { $inc: incGlobal }
  ).catch(() => {});

  if (userId) {
    const userObjectId = toObjectId(userId, "userId");
    await SearchUsage.updateOne(
      {
        periodKey,
        scope: "user",
        userId: userObjectId,
        ...(refundReservation && !success ? { reservedCount: { $gt: 0 } } : {}),
      },
      { $inc: incGlobal }
    ).catch(() => {});
  }

  return getSearchUsageSummary({ userId, config });
}

export async function recordSearchCacheHit({ userId = null } = {}) {
  await connectToDatabase();
  if (userId) {
    const User = (await import("@/models/User")).default;
    const userDoc = await User.findById(userId).select("limitsOverride").lean().catch(() => null);
    await reserveDailySearchQuota({
      userId: String(userId),
      limitsOverride: userDoc?.limitsOverride || null,
    });
  }
  const periodKey = getCurrentPeriodKey();

  await ensureUsageDoc({
    periodKey,
    scope: "global",
    userObjectId: null,
    limit: getSearchConfig().monthlyLimit || 250,
  });

  await SearchUsage.updateOne(
    { periodKey, scope: "global", userId: null },
    { $inc: { cacheHits: 1 } }
  ).catch(() => {});

  if (userId) {
    const userObjectId = toObjectId(userId, "userId");
    await ensureUsageDoc({
      periodKey,
      scope: "user",
      userObjectId,
      limit: getSearchConfig().monthlyLimit || 250,
    });
    await SearchUsage.updateOne(
      { periodKey, scope: "user", userId: userObjectId },
      { $inc: { cacheHits: 1 } }
    ).catch(() => {});
  }
}

export async function getSearchUsageSummary({
  userId = null,
  config = getSearchConfig(),
} = {}) {
  await connectToDatabase();
  if (userId) {
    const User = (await import("@/models/User")).default;
    const userDoc = await User.findById(userId).select("limitsOverride").lean().catch(() => null);
    await reserveDailySearchQuota({
      userId: String(userId),
      limitsOverride: userDoc?.limitsOverride || null,
    });
  }
  const periodKey = getCurrentPeriodKey();
  const monthlyLimit = config.monthlyLimit || 250;

  const globalDoc = await SearchUsage.findOne({
    periodKey,
    scope: "global",
    userId: null,
  }).lean();

  const used = globalDoc?.reservedCount || 0;
  let userStats = null;

  if (userId) {
    const userObjectId = toObjectId(userId, "userId");
    const userDoc = await SearchUsage.findOne({
      periodKey,
      scope: "user",
      userId: userObjectId,
    }).lean();
    if (userDoc) {
      userStats = {
        reservedCount: userDoc.reservedCount || 0,
        webSearches: userDoc.webSearches || 0,
        imageSearches: userDoc.imageSearches || 0,
        cacheHits: userDoc.cacheHits || 0,
        successfulSearches: userDoc.successfulSearches || 0,
        failedSearches: userDoc.failedSearches || 0,
      };
    }
  }

  return {
    periodKey,
    used,
    limit: monthlyLimit,
    remaining: Math.max(0, monthlyLimit - used),
    webSearches: globalDoc?.webSearches || 0,
    imageSearches: globalDoc?.imageSearches || 0,
    cacheHits: globalDoc?.cacheHits || 0,
    successfulSearches: globalDoc?.successfulSearches || 0,
    failedSearches: globalDoc?.failedSearches || 0,
    user: userStats,
  };
}

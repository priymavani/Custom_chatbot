import "server-only";
import mongoose from "mongoose";
import { getDatabaseConfig } from "@/config/app.config";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const globalForMongoose = globalThis;

if (!globalForMongoose.__mongooseCache) {
  globalForMongoose.__mongooseCache = {
    conn: null,
    promise: null,
    uri: null,
  };
}

/**
 * Establishes and caches a Mongoose connection across hot reloads, concurrent
 * requests, and serverless invocations. Never connects during static builds.
 */
export async function connectToDatabase(uriOverride) {
  const cache = globalForMongoose.__mongooseCache;
  const dbConfig = uriOverride
    ? {
        uri: uriOverride,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
      }
    : getDatabaseConfig();

  if (cache.conn && cache.uri === dbConfig.uri && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (cache.uri && cache.uri !== dbConfig.uri && mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    cache.conn = null;
    cache.promise = null;
  }

  if (!cache.promise) {
    cache.uri = dbConfig.uri;
    cache.promise = mongoose
      .connect(dbConfig.uri, {
        bufferCommands: false,
        serverSelectionTimeoutMS: dbConfig.serverSelectionTimeoutMS,
        connectTimeoutMS: dbConfig.connectTimeoutMS,
        socketTimeoutMS: dbConfig.socketTimeoutMS,
        maxPoolSize: dbConfig.maxPoolSize,
      })
      .then((mongooseInstance) => {
        cache.conn = mongooseInstance;
        return mongooseInstance;
      })
      .catch((error) => {
        cache.promise = null;
        cache.conn = null;
        throw handleDatabaseError(error);
      });
  }

  try {
    cache.conn = await cache.promise;
    return cache.conn;
  } catch (error) {
    cache.promise = null;
    cache.conn = null;
    throw error;
  }
}

export async function disconnectFromDatabase() {
  const cache = globalForMongoose.__mongooseCache;
  cache.promise = null;
  cache.conn = null;
  cache.uri = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function isValidObjectId(value) {
  if (typeof value !== "string" && !(value instanceof mongoose.Types.ObjectId)) {
    return false;
  }
  const str = String(value);
  return mongoose.Types.ObjectId.isValid(str) && String(new mongoose.Types.ObjectId(str)) === str;
}

export function toObjectId(value, fieldName = "id") {
  if (!isValidObjectId(value)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, `Invalid ${fieldName}.`, {
      status: 400,
    });
  }
  return new mongoose.Types.ObjectId(String(value));
}

export function supportsTransactions() {
  const topologyType = mongoose.connection?.client?.topology?.description?.type || "";
  return (
    topologyType === "ReplicaSetWithPrimary" ||
    topologyType === "ReplicaSetNoPrimary" ||
    topologyType === "Sharded"
  );
}

/**
 * Executes multi-document database work inside a MongoDB transaction when running
 * against a replica set / mongos topology. Falls back to ordered execution when
 * connected to a standalone MongoDB instance (documented in docs/DATABASE.md).
 */
export async function runInOptionalTransaction(work) {
  await connectToDatabase();

  if (!supportsTransactions()) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    const message = String(error?.message || "");
    if (
      error?.code === 20 ||
      message.includes("Transaction numbers are only allowed on a replica set member or mongos")
    ) {
      return work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

/**
 * Normalizes Mongoose/MongoDB driver errors without leaking URIs or internal details.
 */
export function handleDatabaseError(error, { duplicateMessage = "Record already exists." } = {}) {
  if (error instanceof AppError) {
    return error;
  }

  if (error?.code === 11000) {
    return new AppError(ERROR_CODES.CONFLICT, duplicateMessage, {
      status: 409,
      cause: error,
    });
  }

  const name = String(error?.name || "");
  if (name === "ValidationError" || name === "CastError") {
    return new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid database request.", {
      status: 400,
      cause: error,
    });
  }

  return new AppError(
    ERROR_CODES.DATABASE_ERROR,
    "Unable to complete database operation right now. Please try again.",
    { status: 503, retryable: true, cause: error }
  );
}

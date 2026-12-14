import "server-only";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const DEFAULT_SESSION_TTL_DAYS = 7;
const DEFAULT_BCRYPT_SALT_ROUNDS = 12;

const DEFAULT_GUEST_MAX_REQUESTS = 2;
const DEFAULT_GUEST_SESSION_TTL_HOURS = 24;
const DEFAULT_GUEST_MAX_MESSAGE_LENGTH = 2000;
const DEFAULT_GUEST_MAX_OUTPUT_TOKENS = 1024;

function parseBoundedInt(value, fallback, { min, max, envName }) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Server configuration error: ${envName} must be an integer between ${min} and ${max}.`,
      { status: 500, retryable: false }
    );
  }
  return parsed;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new AppError(
    ERROR_CODES.INVALID_REQUEST,
    "Server configuration error: GUEST_CHAT_ENABLED must be 'true' or 'false'.",
    { status: 500, retryable: false }
  );
}

/**
 * Returns server-side MongoDB configuration without exposing credentials.
 */
export function getDatabaseConfig() {
  const uri = process.env.MONGODB_URI?.trim() || "";
  if (!uri) {
    throw new AppError(
      ERROR_CODES.DATABASE_ERROR,
      "Database connection is not configured on the server. Please set MONGODB_URI.",
      { status: 503, retryable: false }
    );
  }

  if (!uri.startsWith("mongodb://") && !uri.startsWith("mongodb+srv://")) {
    throw new AppError(
      ERROR_CODES.DATABASE_ERROR,
      "Server configuration error: MONGODB_URI must use a valid mongodb:// or mongodb+srv:// scheme.",
      { status: 500, retryable: false }
    );
  }

  return {
    uri,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
  };
}

/**
 * Returns server-side authentication and session cookie configuration.
 */
export function getAuthConfig() {
  const sessionTtlDays = parseBoundedInt(
    process.env.AUTH_SESSION_TTL_DAYS,
    DEFAULT_SESSION_TTL_DAYS,
    { min: 1, max: 90, envName: "AUTH_SESSION_TTL_DAYS" }
  );

  const bcryptSaltRounds = parseBoundedInt(
    process.env.BCRYPT_SALT_ROUNDS,
    DEFAULT_BCRYPT_SALT_ROUNDS,
    { min: 4, max: 15, envName: "BCRYPT_SALT_ROUNDS" }
  );

  return {
    cookieName: "novachat_session",
    sessionTtlDays,
    sessionTtlMs: sessionTtlDays * 24 * 60 * 60 * 1000,
    bcryptSaltRounds,
    isProduction: process.env.NODE_ENV === "production",
  };
}

/**
 * Returns server-side guest session, quota, and abuse-control configuration.
 */
export function getGuestConfig() {
  const enabled = parseBoolean(process.env.GUEST_CHAT_ENABLED, true);
  const maxRequests = parseBoundedInt(
    process.env.GUEST_MAX_REQUESTS,
    DEFAULT_GUEST_MAX_REQUESTS,
    { min: 1, max: 20, envName: "GUEST_MAX_REQUESTS" }
  );
  const ttlHours = parseBoundedInt(
    process.env.GUEST_SESSION_TTL_HOURS,
    DEFAULT_GUEST_SESSION_TTL_HOURS,
    { min: 1, max: 168, envName: "GUEST_SESSION_TTL_HOURS" }
  );
  const maxMessageLength = parseBoundedInt(
    process.env.GUEST_MAX_MESSAGE_LENGTH,
    DEFAULT_GUEST_MAX_MESSAGE_LENGTH,
    { min: 50, max: 16000, envName: "GUEST_MAX_MESSAGE_LENGTH" }
  );
  const maxOutputTokens = parseBoundedInt(
    process.env.GUEST_MAX_OUTPUT_TOKENS,
    DEFAULT_GUEST_MAX_OUTPUT_TOKENS,
    { min: 128, max: 8192, envName: "GUEST_MAX_OUTPUT_TOKENS" }
  );

  return {
    enabled,
    cookieName: "novachat_guest_session",
    maxRequests,
    ttlHours,
    ttlMs: ttlHours * 60 * 60 * 1000,
    maxMessageLength,
    maxOutputTokens,
    isProduction: process.env.NODE_ENV === "production",
    ipRateLimit: {
      windowMs: 60 * 1000,
      maxRequests: 15,
    },
    sharedSafeguard: {
      windowMs: 60 * 60 * 1000,
      maxRequests: 500,
    },
  };
}

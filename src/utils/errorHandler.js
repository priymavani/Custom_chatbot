export const ERROR_CODES = {
  MISSING_API_KEY: "MISSING_API_KEY",
  INVALID_API_KEY: "INVALID_API_KEY",
  INVALID_REQUEST: "INVALID_REQUEST",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  CONTEXT_BUDGET_EXCEEDED: "CONTEXT_BUDGET_EXCEEDED",
  TOKEN_LIMIT_EXCEEDED: "TOKEN_LIMIT_EXCEEDED",
  UNSUPPORTED_MODEL: "UNSUPPORTED_MODEL",
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
  INSUFFICIENT_QUOTA: "INSUFFICIENT_QUOTA",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE",
  NETWORK_ERROR: "NETWORK_ERROR",
  REQUEST_TIMEOUT: "REQUEST_TIMEOUT",
  STREAM_INTERRUPTED: "STREAM_INTERRUPTED",
  REQUEST_ABORTED: "REQUEST_ABORTED",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  CONCURRENT_GENERATION: "CONCURRENT_GENERATION",
  DUPLICATE_EMAIL: "DUPLICATE_EMAIL",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  GUEST_LIMIT_REACHED: "GUEST_LIMIT_REACHED",
  GUEST_SESSION_EXPIRED: "GUEST_SESSION_EXPIRED",
  GUEST_SESSION_INVALID: "GUEST_SESSION_INVALID",
  GUEST_CHAT_DISABLED: "GUEST_CHAT_DISABLED",
  SEARCH_UNAVAILABLE: "SEARCH_UNAVAILABLE",
  SEARCH_QUOTA_EXCEEDED: "SEARCH_QUOTA_EXCEEDED",
  SEARCH_NOT_ALLOWED: "SEARCH_NOT_ALLOWED",
  TOOL_TIMEOUT: "TOOL_TIMEOUT",
  TOOL_EXECUTION_FAILED: "TOOL_EXECUTION_FAILED",
  TOOL_LIMIT_EXCEEDED: "TOOL_LIMIT_EXCEEDED",
  TOOL_VALIDATION_ERROR: "TOOL_VALIDATION_ERROR",
  MEMORY_DISABLED: "MEMORY_DISABLED",
  MEMORY_LIMIT_REACHED: "MEMORY_LIMIT_REACHED",
  MEMORY_NOT_FOUND: "MEMORY_NOT_FOUND",
  MEMORY_VALIDATION_ERROR: "MEMORY_VALIDATION_ERROR",
  MEMORY_EXTRACTION_FAILED: "MEMORY_EXTRACTION_FAILED",
  MEMORY_UPDATE_FAILED: "MEMORY_UPDATE_FAILED",
  MEMORY_DELETE_FAILED: "MEMORY_DELETE_FAILED",
  MEMORY_CONFLICT: "MEMORY_CONFLICT",
  SUMMARY_GENERATION_FAILED: "SUMMARY_GENERATION_FAILED",
  EMBEDDING_MODEL_UNAVAILABLE: "EMBEDDING_MODEL_UNAVAILABLE",
  EMBEDDING_GENERATION_FAILED: "EMBEDDING_GENERATION_FAILED",
  EMBEDDING_DIMENSION_MISMATCH: "EMBEDDING_DIMENSION_MISMATCH",
  HISTORICAL_RETRIEVAL_FAILED: "HISTORICAL_RETRIEVAL_FAILED",
  HISTORY_RETRIEVAL_DISABLED: "HISTORY_RETRIEVAL_DISABLED",
  VECTOR_SEARCH_UNAVAILABLE: "VECTOR_SEARCH_UNAVAILABLE",
  INSPECTOR_UNAVAILABLE: "INSPECTOR_UNAVAILABLE",
  FILE_TOO_LARGE: "FILE_TOO_LARGE",
  UNSUPPORTED_FILE_TYPE: "UNSUPPORTED_FILE_TYPE",
  STORAGE_QUOTA_EXCEEDED: "STORAGE_QUOTA_EXCEEDED",
  ATTACHMENT_NOT_FOUND: "ATTACHMENT_NOT_FOUND",
  ATTACHMENT_LIMIT_EXCEEDED: "ATTACHMENT_LIMIT_EXCEEDED",
  DOCUMENT_PROCESSING_FAILED: "DOCUMENT_PROCESSING_FAILED",
  DOCUMENT_TOO_LARGE: "DOCUMENT_TOO_LARGE",
  DOCUMENT_TIMEOUT: "DOCUMENT_TIMEOUT",
  SCANNED_PDF_UNSUPPORTED: "SCANNED_PDF_UNSUPPORTED",
  RESOURCE_LIMIT_EXCEEDED: "RESOURCE_LIMIT_EXCEEDED",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  MAINTENANCE_UNAUTHORIZED: "MAINTENANCE_UNAUTHORIZED",
  GUEST_MIGRATION_FAILED: "GUEST_MIGRATION_FAILED",
  GUEST_MIGRATION_CONFLICT: "GUEST_MIGRATION_CONFLICT",
  AUTHENTICATION_REQUIRED: "AUTHENTICATION_REQUIRED",
  DATABASE_ERROR: "DATABASE_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
};

export class AppError extends Error {
  constructor(
    code,
    message,
    {
      status = 500,
      retryable = false,
      retryAfterSeconds = null,
      cause = null,
    } = {}
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
    if (cause) {
      this.cause = cause;
    }
  }
}

export function isAbortError(error) {
  if (!error) return false;
  if (error instanceof AppError && error.code === ERROR_CODES.REQUEST_ABORTED) {
    return true;
  }
  const name = String(error.name || "");
  const message = String(error.message || "").toLowerCase();
  return (
    name === "AbortError" ||
    name === "APIUserAbortError" ||
    error.code === "ABORT_ERR" ||
    message.includes("aborted")
  );
}

export function getHeaderValue(headers, name) {
  if (!headers || !name) return null;
  if (typeof headers.get === "function") {
    return headers.get(name);
  }
  const lower = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return val;
    }
  }
  return null;
}

export function parseRetryAfterSeconds(headers) {
  const raw = getHeaderValue(headers, "retry-after");
  if (!raw) return null;
  const parsed = Number.parseFloat(String(raw).trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Math.ceil(parsed);
}

/**
 * Normalizes any server, database, auth, or Groq provider error into a safe, user-facing shape.
 * Raw provider/database payloads, stack traces, URIs, and secrets are never surfaced.
 */
export function normalizeError(error) {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      status: error.status,
      retryable: error.retryable,
      retryAfterSeconds: error.retryAfterSeconds ?? null,
    };
  }

  if (isAbortError(error)) {
    return {
      code: ERROR_CODES.REQUEST_ABORTED,
      message: "Generation stopped.",
      status: 499,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  const errorName = String(error?.name || "");
  if (errorName === "ValidationError") {
    return {
      code: ERROR_CODES.INVALID_REQUEST,
      message: "Submitted data failed validation.",
      status: 400,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (errorName === "CastError") {
    return {
      code: ERROR_CODES.INVALID_REQUEST,
      message: "Invalid resource identifier format.",
      status: 400,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (error?.code === 11000) {
    return {
      code: ERROR_CODES.CONFLICT,
      message: "A conflicting record already exists.",
      status: 409,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (
    errorName === "MongooseServerSelectionError" ||
    errorName === "MongoNetworkError" ||
    errorName === "MongoTimeoutError"
  ) {
    return {
      code: ERROR_CODES.DATABASE_ERROR,
      message: "Database service is temporarily unavailable. Please try again.",
      status: 503,
      retryable: true,
      retryAfterSeconds: null,
    };
  }

  const status = typeof error?.status === "number" ? error.status : null;
  const providerCode = String(error?.code || error?.error?.code || "").toLowerCase();
  const providerType = String(error?.type || error?.error?.type || "").toLowerCase();
  const rawMessage = String(error?.message || "").toLowerCase();
  const retryAfterSeconds = parseRetryAfterSeconds(error?.headers);

  if (
    status === 401 ||
    errorName === "AuthenticationError" ||
    providerCode === "invalid_api_key"
  ) {
    return {
      code: ERROR_CODES.INVALID_API_KEY,
      message: "Groq API authentication failed. Please check the server GROQ_API_KEY.",
      status: 401,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (
    providerCode === "insufficient_quota" ||
    providerType === "insufficient_quota" ||
    rawMessage.includes("insufficient_quota") ||
    rawMessage.includes("exceeded your current quota")
  ) {
    return {
      code: ERROR_CODES.INSUFFICIENT_QUOTA,
      message: "Groq usage quota has been exceeded. Please check your Groq account limits.",
      status: 429,
      retryable: false,
      retryAfterSeconds,
    };
  }

  if (
    status === 429 ||
    errorName === "RateLimitError" ||
    providerCode === "rate_limit_exceeded"
  ) {
    const waitHint = retryAfterSeconds
      ? ` Please wait ${retryAfterSeconds} second${retryAfterSeconds === 1 ? "" : "s"} and try again.`
      : " Please wait a moment and try again.";

    return {
      code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
      message: `Groq rate limit exceeded.${waitHint}`,
      status: 429,
      retryable: true,
      retryAfterSeconds,
    };
  }

  if (
    status === 413 ||
    providerCode === "context_length_exceeded" ||
    providerCode === "tokens_exceeded" ||
    rawMessage.includes("context_length_exceeded") ||
    rawMessage.includes("request too large") ||
    rawMessage.includes("token limit") ||
    rawMessage.includes("tokens per minute")
  ) {
    return {
      code: ERROR_CODES.TOKEN_LIMIT_EXCEEDED,
      message:
        "The conversation exceeds Groq's token limit for this request. Start a new chat or shorten your message.",
      status: 413,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (
    providerCode === "model_not_found" ||
    providerCode === "model_decommissioned" ||
    (status === 404 && rawMessage.includes("model")) ||
    (status === 400 && rawMessage.includes("model"))
  ) {
    return {
      code: ERROR_CODES.UNSUPPORTED_MODEL,
      message: "The configured Groq model is invalid or unavailable for this API key.",
      status: 400,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  if (
    errorName === "APIConnectionTimeoutError" ||
    status === 504 ||
    providerCode === "etimedout" ||
    rawMessage.includes("timeout") ||
    rawMessage.includes("timed out")
  ) {
    return {
      code: ERROR_CODES.REQUEST_TIMEOUT,
      message: "The Groq API request timed out. Please try again.",
      status: 504,
      retryable: true,
      retryAfterSeconds: null,
    };
  }

  if (
    status === 502 ||
    status === 503 ||
    errorName === "InternalServerError" ||
    providerCode === "service_unavailable"
  ) {
    return {
      code: ERROR_CODES.PROVIDER_UNAVAILABLE,
      message: "Groq AI service is temporarily unavailable. Please try again shortly.",
      status: 503,
      retryable: true,
      retryAfterSeconds,
    };
  }

  if (
    errorName === "APIConnectionError" ||
    providerCode === "econnreset" ||
    providerCode === "enotfound" ||
    providerCode === "econnrefused" ||
    rawMessage.includes("network") ||
    rawMessage.includes("fetch failed")
  ) {
    return {
      code: ERROR_CODES.NETWORK_ERROR,
      message: "Unable to reach Groq API due to a network error. Please try again.",
      status: 502,
      retryable: true,
      retryAfterSeconds: null,
    };
  }

  if (status === 400 || errorName === "BadRequestError") {
    return {
      code: ERROR_CODES.INVALID_REQUEST,
      message: "The request could not be processed by the Groq API.",
      status: 400,
      retryable: false,
      retryAfterSeconds: null,
    };
  }

  return {
    code: ERROR_CODES.INTERNAL_ERROR,
    message: "Something went wrong while generating a response. Please try again.",
    status: 500,
    retryable: true,
    retryAfterSeconds: null,
  };
}

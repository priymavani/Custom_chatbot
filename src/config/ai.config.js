import "server-only";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
export const GROQ_PROVIDER_NAME = "Groq";

const DEFAULT_MODEL = "openai/gpt-oss-20b";
const DEFAULT_MAX_OUTPUT_TOKENS = 2048;
const DEFAULT_CONTEXT_TOKEN_BUDGET = 6000;
const DEFAULT_REASONING_EFFORT = "low";
const VALID_REASONING_EFFORTS = new Set(["low", "medium", "high"]);

const MODEL_DISPLAY_NAMES = {
  "openai/gpt-oss-20b": "GPT-OSS 20B",
};

function parsePositiveInt(value, fallback, envName) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Server configuration error: ${envName} must be a positive integer.`,
      { status: 500, retryable: false }
    );
  }
  return parsed;
}

function parseReasoningEffort(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return DEFAULT_REASONING_EFFORT;
  }
  const normalized = String(value).trim().toLowerCase();
  if (!VALID_REASONING_EFFORTS.has(normalized)) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "Server configuration error: AI_REASONING_EFFORT must be 'low', 'medium', or 'high'.",
      { status: 500, retryable: false }
    );
  }
  return normalized;
}

export function formatModelDisplayName(modelId) {
  if (!modelId) return "GPT-OSS 20B";
  return MODEL_DISPLAY_NAMES[modelId] || modelId;
}

/**
 * Returns server-side Groq AI configuration derived from environment variables.
 * Never expose secrets from this object to client components.
 */
export function getAiConfig() {
  const apiKey = process.env.GROQ_API_KEY?.trim() || "";
  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL;
  const maxOutputTokens = parsePositiveInt(
    process.env.AI_MAX_OUTPUT_TOKENS,
    DEFAULT_MAX_OUTPUT_TOKENS,
    "AI_MAX_OUTPUT_TOKENS"
  );
  const contextTokenBudget = parsePositiveInt(
    process.env.AI_CONTEXT_TOKEN_BUDGET,
    DEFAULT_CONTEXT_TOKEN_BUDGET,
    "AI_CONTEXT_TOKEN_BUDGET"
  );
  const reasoningEffort = parseReasoningEffort(process.env.AI_REASONING_EFFORT);

  if (contextTokenBudget <= maxOutputTokens) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "Server configuration error: AI_CONTEXT_TOKEN_BUDGET must exceed AI_MAX_OUTPUT_TOKENS.",
      { status: 500, retryable: false }
    );
  }

  return {
    providerName: GROQ_PROVIDER_NAME,
    baseURL: GROQ_BASE_URL,
    apiKey,
    model,
    modelDisplayName: formatModelDisplayName(model),
    maxOutputTokens,
    contextTokenBudget,
    reasoningEffort,
    requestLimits: {
      maxMessageLength: 16000,
      maxMessagesPerRequest: 100,
      maxRequestBytes: 256 * 1024,
      requestTimeoutMs: 60000,
      maxPreStreamRetries: 1,
      maxRetryAfterSeconds: 5,
    },
    rateLimit: {
      windowMs: 60000,
      maxRequests: 30,
    },
  };
}

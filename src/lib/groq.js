import "server-only";
import OpenAI from "openai";
import { getAiConfig, GROQ_BASE_URL } from "@/config/ai.config";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

let cachedClient = null;
let cachedKeySignature = null;

/**
 * Returns a lazily initialized, server-only OpenAI-compatible SDK client
 * configured for Groq's API endpoint (`https://api.groq.com/openai/v1`).
 */
export function getGroqClient(config = getAiConfig()) {
  const { apiKey, baseURL = GROQ_BASE_URL, requestLimits } = config;

  if (!apiKey) {
    throw new AppError(
      ERROR_CODES.MISSING_API_KEY,
      "Groq API key is not configured on the server. Please set GROQ_API_KEY.",
      { status: 503, retryable: false }
    );
  }

  const signature = `${apiKey}::${baseURL}`;
  if (!cachedClient || cachedKeySignature !== signature) {
    cachedClient = new OpenAI({
      apiKey,
      baseURL,
      timeout: requestLimits.requestTimeoutMs,
      // Retries are managed explicitly in groq.service.js so retry-after and caps are enforced.
      maxRetries: 0,
    });
    cachedKeySignature = signature;
  }

  return cachedClient;
}

export function resetGroqClient() {
  cachedClient = null;
  cachedKeySignature = null;
}

export default getGroqClient;

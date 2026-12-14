import "server-only";
import { getGroqClient } from "@/lib/groq";
import {
  AppError,
  ERROR_CODES,
  getHeaderValue,
  isAbortError,
  normalizeError,
  parseRetryAfterSeconds,
} from "@/utils/errorHandler";

const RATE_LIMIT_HEADER_NAMES = [
  "x-ratelimit-limit-requests",
  "x-ratelimit-remaining-requests",
  "x-ratelimit-limit-tokens",
  "x-ratelimit-remaining-tokens",
  "x-ratelimit-reset-requests",
  "x-ratelimit-reset-tokens",
];

/**
 * Extracts Groq rate-limit response headers when present.
 */
export function extractRateLimitHeaders(headers) {
  if (!headers) return null;

  const collected = {};
  for (const headerName of RATE_LIMIT_HEADER_NAMES) {
    const val = getHeaderValue(headers, headerName);
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      collected[headerName] = String(val).trim();
    }
  }

  const retryAfter = parseRetryAfterSeconds(headers);
  if (retryAfter !== null) {
    collected["retry-after"] = String(retryAfter);
  }

  return Object.keys(collected).length > 0 ? collected : null;
}

/**
 * Extracts normalized token usage from a Groq Responses API response object.
 */
export function extractUsageMetadata(response) {
  const usage = response?.usage;
  if (!usage) return null;

  const reasoningTokens =
    usage.output_tokens_details?.reasoning_tokens ?? null;

  return {
    inputTokens: usage.input_tokens ?? null,
    outputTokens: usage.output_tokens ?? null,
    totalTokens: usage.total_tokens ?? null,
    ...(reasoningTokens !== null ? { reasoningTokens } : {}),
  };
}

/**
 * Extracts visible assistant output text from a completed Responses API payload.
 * Excludes internal reasoning items so chain-of-thought is never rendered as normal text.
 */
export function extractResponseText(response) {
  if (!response) return "";
  if (typeof response.output_text === "string") {
    return response.output_text;
  }
  if (Array.isArray(response.output)) {
    return response.output
      .filter((item) => item?.type === "message")
      .flatMap((item) => (Array.isArray(item?.content) ? item.content : []))
      .filter((part) => part?.type === "output_text" && typeof part?.text === "string")
      .map((part) => part.text)
      .join("");
  }
  return "";
}

function sleepWithAbort(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError(ERROR_CODES.REQUEST_ABORTED, "Generation stopped.", { status: 499 }));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError(ERROR_CODES.REQUEST_ABORTED, "Generation stopped.", { status: 499 }));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Initiates a streaming Groq Responses API request using the OpenAI-compatible SDK.
 * Applies a bounded pre-stream retry (at most 1 retry) that respects Groq's `retry-after`
 * header and never retries after streaming has started.
 */
export async function createGroqResponseStream({
  model,
  instructions,
  input,
  maxOutputTokens,
  reasoningEffort = "low",
  maxPreStreamRetries = 1,
  maxRetryAfterSeconds = 5,
  signal,
  client = getGroqClient(),
}) {
  const maxAttempts = 1 + Math.max(0, maxPreStreamRetries);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const requestPromise = client.responses.create(
        {
          model,
          instructions,
          input,
          max_output_tokens: maxOutputTokens,
          reasoning: { effort: reasoningEffort },
          stream: true,
        },
        { signal }
      );

      if (typeof requestPromise?.withResponse === "function") {
        const { data, response } = await requestPromise.withResponse();
        return {
          stream: data,
          rateLimitHeaders: extractRateLimitHeaders(response?.headers),
        };
      }

      const stream = await requestPromise;
      return {
        stream,
        rateLimitHeaders: null,
      };
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Generation stopped.", {
          status: 499,
        });
      }

      const normalized = normalizeError(error);
      const retryAfter = normalized.retryAfterSeconds;
      const canRetry =
        attempt < maxAttempts &&
        normalized.retryable &&
        (retryAfter === null || retryAfter <= maxRetryAfterSeconds);

      if (canRetry) {
        const delayMs = retryAfter ? retryAfter * 1000 : 300;
        await sleepWithAbort(delayMs, signal);
        continue;
      }

      throw new AppError(normalized.code, normalized.message, {
        status: normalized.status,
        retryable: normalized.retryable,
        retryAfterSeconds: normalized.retryAfterSeconds,
        cause: error,
      });
    }
  }
}

/**
 * Consumes an active Groq Responses API stream and yields normalized provider events.
 * Internal reasoning stream events are intentionally ignored and never emitted as text deltas.
 */
export async function* consumeGroqStream(streamOrEnvelope, { signal } = {}) {
  const stream =
    streamOrEnvelope && "stream" in streamOrEnvelope
      ? streamOrEnvelope.stream
      : streamOrEnvelope;

  let streamedText = "";

  try {
    for await (const event of stream) {
      if (signal?.aborted) {
        throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Generation stopped.", {
          status: 499,
        });
      }

      if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
        streamedText += event.delta;
        yield {
          type: "text.delta",
          text: event.delta,
        };
      } else if (event.type === "response.completed") {
        const usage = extractUsageMetadata(event.response);
        const fullText = extractResponseText(event.response);

        if (!streamedText && fullText) {
          streamedText = fullText;
          yield {
            type: "text.delta",
            text: fullText,
          };
        }

        if (usage) {
          yield {
            type: "usage",
            usage,
          };
        }

        yield {
          type: "completed",
          responseId: event.response?.id || null,
        };
      } else if (event.type === "response.failed") {
        const errInfo = event.response?.error;
        const normalized = normalizeError({
          code: errInfo?.code,
          message: errInfo?.message || "Response generation failed.",
          status: 502,
        });
        throw new AppError(normalized.code, normalized.message, {
          status: normalized.status,
          retryable: true,
        });
      } else if (event.type === "response.incomplete") {
        const reason = event.response?.incomplete_details?.reason;
        const usage = extractUsageMetadata(event.response);
        if (usage) {
          yield {
            type: "usage",
            usage,
          };
        }
        yield {
          type: "incomplete",
          reason: reason || "incomplete",
        };
      } else if (event.type === "error") {
        const normalized = normalizeError({
          code: event.code,
          message: event.message || "Streaming provider error.",
          status: 502,
        });
        throw new AppError(normalized.code, normalized.message, {
          status: normalized.status,
          retryable: true,
        });
      }
      // Explicitly ignore reasoning events (e.g. response.reasoning_text.delta,
      // response.reasoning_summary_text.delta) so reasoning tokens are not rendered as output.
    }
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Generation stopped.", {
        status: 499,
      });
    }
    if (error instanceof AppError) {
      throw error;
    }
    const normalized = normalizeError(error);
    throw new AppError(normalized.code, normalized.message, {
      status: normalized.status,
      retryable: normalized.retryable,
      retryAfterSeconds: normalized.retryAfterSeconds,
      cause: error,
    });
  }
}

/**
 * Convenience generator that opens and streams a Groq Responses API request.
 */
export async function* streamGroqResponse(params) {
  const envelope = await createGroqResponseStream(params);
  yield* consumeGroqStream(envelope, { signal: params.signal });
}

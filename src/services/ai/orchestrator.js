import "server-only";
import { randomUUID } from "node:crypto";
import { getAiConfig } from "@/config/ai.config";
import { validateChatRequest } from "@/lib/validation";
import { SSE_EVENTS } from "@/lib/stream";
import { buildContext } from "@/services/context/contextBuilder";
import {
  consumeGroqStream,
  createGroqResponseStream,
} from "@/services/ai/groq.service";
import { AppError, ERROR_CODES, isAbortError, normalizeError } from "@/utils/errorHandler";

/**
 * Validates the chat request, constructs token-budgeted context, and initiates
 * the Groq Responses API stream before any SSE response bytes are written.
 *
 * Future phases will extend this pipeline with:
 * - Phase 3: SerpAPI Google Search, Image Search, and function calling
 * - Phase 4: Persistent long-term memory retrieval and extraction
 * - Phase 5: Semantic retrieval and conversation summarization
 */
export async function startChatOrchestration(
  payload,
  {
    signal,
    config = getAiConfig(),
    createStream = createGroqResponseStream,
    consumeStream = consumeGroqStream,
  } = {}
) {
  if (!config.apiKey) {
    throw new AppError(
      ERROR_CODES.MISSING_API_KEY,
      "Groq API key is not configured on the server. Please set GROQ_API_KEY.",
      { status: 503, retryable: false }
    );
  }

  const validated = validateChatRequest(payload, {
    maxMessageLength: config.requestLimits.maxMessageLength,
    maxMessages: config.requestLimits.maxMessagesPerRequest,
  });

  const context = buildContext({
    messages: validated.messages,
    config,
  });

  const messageId = `msg_${randomUUID()}`;
  const streamResult = await createStream({
    model: config.model,
    instructions: context.instructions,
    input: context.input,
    maxOutputTokens: config.maxOutputTokens,
    reasoningEffort: config.reasoningEffort,
    maxPreStreamRetries: config.requestLimits.maxPreStreamRetries,
    maxRetryAfterSeconds: config.requestLimits.maxRetryAfterSeconds,
    signal,
  });

  const rateLimitHeaders = streamResult?.rateLimitHeaders || null;

  async function* streamEvents() {
    yield {
      event: SSE_EVENTS.MESSAGE_START,
      data: {
        messageId,
        conversationId: validated.conversationId,
        provider: config.providerName,
        model: config.modelDisplayName || config.model,
        modelId: config.model,
      },
    };

    let latestUsage = null;

    try {
      for await (const item of consumeStream(streamResult, { signal })) {
        if (signal?.aborted) {
          return;
        }

        if (item.type === "text.delta") {
          yield {
            event: SSE_EVENTS.TEXT_DELTA,
            data: { text: item.text },
          };
        } else if (item.type === "usage") {
          latestUsage = item.usage;
        } else if (item.type === "incomplete") {
          yield {
            event: SSE_EVENTS.TEXT_DELTA,
            data: {
              text: "\n\n*[Response reached output limit and was truncated.]*",
            },
          };
        }
      }

      if (signal?.aborted) {
        return;
      }

      if (latestUsage) {
        yield {
          event: SSE_EVENTS.USAGE,
          data: {
            usage: latestUsage,
            contextStats: context.stats,
          },
        };
      }

      yield {
        event: SSE_EVENTS.MESSAGE_COMPLETED,
        data: {
          messageId,
          conversationId: validated.conversationId,
          provider: config.providerName,
          model: config.modelDisplayName || config.model,
          modelId: config.model,
        },
      };

      yield {
        event: SSE_EVENTS.DONE,
        data: {},
      };
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        return;
      }

      const normalized = normalizeError(error);
      yield {
        event: SSE_EVENTS.ERROR,
        data: {
          code: normalized.code,
          message: normalized.message,
          retryable: normalized.retryable,
        },
      };
      yield {
        event: SSE_EVENTS.DONE,
        data: {},
      };
    }
  }

  return {
    messageId,
    conversationId: validated.conversationId,
    provider: config.providerName,
    model: config.model,
    modelDisplayName: config.modelDisplayName,
    context,
    rateLimitHeaders,
    streamEvents,
  };
}

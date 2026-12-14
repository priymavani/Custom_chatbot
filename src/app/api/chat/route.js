import { NextResponse } from "next/server";
import { getAiConfig } from "@/config/ai.config";
import { formatSseEvent } from "@/lib/stream";
import { startChatOrchestration } from "@/services/ai/orchestrator";
import { AppError, ERROR_CODES, isAbortError, normalizeError } from "@/utils/errorHandler";
import { checkRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getClientIdentifier(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip")?.trim() || "local-dev";
}

function errorJsonResponse(normalized) {
  const headers = {};
  if (normalized.retryAfterSeconds) {
    headers["Retry-After"] = String(normalized.retryAfterSeconds);
  }

  return NextResponse.json(
    {
      error: {
        code: normalized.code,
        message: normalized.message,
        retryable: normalized.retryable,
        ...(normalized.retryAfterSeconds
          ? { retryAfterSeconds: normalized.retryAfterSeconds }
          : {}),
      },
    },
    { status: normalized.status, headers }
  );
}

export async function POST(request) {
  let config;
  try {
    config = getAiConfig();
  } catch (error) {
    return errorJsonResponse(normalizeError(error));
  }

  const rateResult = checkRateLimit(getClientIdentifier(request), config.rateLimit);
  if (!rateResult.allowed) {
    return errorJsonResponse({
      code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
      message: "Rate limit exceeded. Please wait before sending another message.",
      status: 429,
      retryable: true,
      retryAfterSeconds: rateResult.retryAfterSeconds,
    });
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return errorJsonResponse(
      normalizeError(
        new AppError(ERROR_CODES.INVALID_REQUEST, "Unable to read request body.", {
          status: 400,
        })
      )
    );
  }

  const byteLength = Buffer.byteLength(rawBody, "utf8");
  if (byteLength > config.requestLimits.maxRequestBytes) {
    return errorJsonResponse(
      normalizeError(
        new AppError(
          ERROR_CODES.PAYLOAD_TOO_LARGE,
          "Request payload exceeds the maximum allowed size.",
          { status: 413 }
        )
      )
    );
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return errorJsonResponse(
      normalizeError(
        new AppError(ERROR_CODES.INVALID_REQUEST, "Request body must be valid JSON.", {
          status: 400,
        })
      )
    );
  }

  const abortController = new AbortController();
  const onRequestAbort = () => abortController.abort();
  request.signal?.addEventListener("abort", onRequestAbort, { once: true });

  let orchestration;
  try {
    orchestration = await startChatOrchestration(payload, {
      signal: abortController.signal,
      config,
    });
  } catch (error) {
    request.signal?.removeEventListener("abort", onRequestAbort);

    if (abortController.signal.aborted || isAbortError(error)) {
      return new Response(null, { status: 499 });
    }

    return errorJsonResponse(normalizeError(error));
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const sseEvent of orchestration.streamEvents()) {
          if (abortController.signal.aborted) {
            break;
          }
          const chunk = formatSseEvent(sseEvent.event, sseEvent.data);
          controller.enqueue(encoder.encode(chunk));
        }
      } catch {
        // Stream iteration errors are normalized inside orchestrator.streamEvents()
      } finally {
        request.signal?.removeEventListener("abort", onRequestAbort);
        try {
          controller.close();
        } catch {
          // Ignore if stream was already closed/cancelled
        }
      }
    },
    cancel() {
      abortController.abort();
      request.signal?.removeEventListener("abort", onRequestAbort);
    },
  });

  const responseHeaders = {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    ...(orchestration.rateLimitHeaders || {}),
  };

  return new Response(stream, {
    status: 200,
    headers: responseHeaders,
  });
}

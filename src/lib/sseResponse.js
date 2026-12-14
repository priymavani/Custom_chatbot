import "server-only";
import { NextResponse } from "next/server";
import { formatSseEvent } from "@/lib/stream";

export function createSseResponse(orchestration, request, abortController, onRequestAbort) {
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
        // Errors are normalized inside orchestration.streamEvents()
      } finally {
        request.signal?.removeEventListener("abort", onRequestAbort);
        try {
          controller.close();
        } catch {
          // Ignore if stream already closed
        }
      }
    },
    cancel() {
      abortController.abort();
      request.signal?.removeEventListener("abort", onRequestAbort);
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...(orchestration.rateLimitHeaders || {}),
    },
  });
}

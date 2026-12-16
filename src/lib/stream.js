/**
 * Normalized SSE event protocol utilities shared by server stream emission
 * and client Fetch ReadableStream parsing.
 *
 * Supported Phase 1 events:
 * - message.start
 * - text.delta
 * - message.completed
 * - usage
 * - error
 * - done
 *
 * Protocol is extensible for future events:
 * - tool.start, tool.completed, images, sources, memory.updated
 */

export const SSE_EVENTS = {
  CONVERSATION_CREATED: "conversation.created",
  MESSAGE_START: "message.start",
  TEXT_DELTA: "text.delta",
  TOOL_START: "tool.start",
  TOOL_COMPLETED: "tool.completed",
  TOOL_ERROR: "tool.error",
  IMAGES: "images",
  SOURCES: "sources",
  MEMORY_SAVED: "memory.saved",
  MEMORY_UPDATED: "memory.updated",
  MEMORY_DELETED: "memory.deleted",
  MEMORY_USED: "memory.used",
  CONTEXT_PREPARED: "context.prepared",
  CONTEXT_RETRIEVED: "context.retrieved",
  CONTEXT_SUMMARY_UPDATED: "context.summary_updated",
  INSPECTOR_COMPLETED: "inspector.completed",
  DOCUMENT_PROCESSING: "document.processing",
  DOCUMENT_READY: "document.ready",
  DOCUMENT_RETRIEVED: "document.retrieved",
  DOCUMENT_SOURCES: "document.sources",
  MESSAGE_COMPLETED: "message.completed",
  USAGE: "usage",
  GUEST_USAGE: "guest.usage",
  AUTH_REQUIRED: "auth.required",
  ERROR: "error",
  DONE: "done",
};

/**
 * Serializes a single SSE event frame (`event:` + `data:` + blank line).
 */
export function formatSseEvent(event, data = {}) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Parses a raw SSE frame string into `{ event, data }`.
 * Returns null for keepalive comments or empty blocks.
 */
export function parseSseFrame(frame) {
  if (!frame || !frame.trim()) {
    return null;
  }

  const lines = frame.split(/\r?\n/);
  let eventName = "message";
  const dataLines = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const rawData = dataLines.join("\n");
  try {
    return {
      event: eventName,
      data: JSON.parse(rawData),
    };
  } catch {
    return {
      event: eventName,
      data: { raw: rawData },
    };
  }
}

/**
 * Consumes a Fetch `ReadableStream<Uint8Array>` from a streaming POST endpoint.
 * Correctly handles partial chunks, multi-event chunks, and CRLF line endings.
 */
export async function readSseStream(stream, onEvent, { signal } = {}) {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const flushFrames = () => {
    // SSE frames are separated by double newline (\n\n or \r\n\r\n)
    const normalized = buffer.replace(/\r\n/g, "\n");
    const parts = normalized.split("\n\n");
    buffer = parts.pop() ?? "";

    for (const frame of parts) {
      const parsed = parseSseFrame(frame);
      if (parsed) {
        onEvent(parsed);
      }
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        break;
      }

      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        flushFrames();
        if (buffer.trim()) {
          const trailing = parseSseFrame(buffer.replace(/\r\n/g, "\n"));
          if (trailing) {
            onEvent(trailing);
          }
          buffer = "";
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      flushFrames();
    }
  } finally {
    reader.releaseLock();
  }
}

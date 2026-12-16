import "server-only";
import { getToolConfig } from "@/config/search.config";
import {
  createToolSignature,
  validateToolCallRequest,
} from "@/services/tools/toolValidator";
import { AppError, ERROR_CODES, isAbortError, normalizeError } from "@/utils/errorHandler";

function runWithTimeout(fn, timeoutMs, parentSignal) {
  if (parentSignal?.aborted) {
    return Promise.reject(
      new AppError(ERROR_CODES.REQUEST_ABORTED, "Tool execution cancelled.", {
        status: 499,
        retryable: false,
      })
    );
  }

  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  const timeoutPromise = new Promise((_, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => {
        if (timedOut) {
          reject(
            new AppError(
              ERROR_CODES.TOOL_TIMEOUT,
              "External tool call timed out.",
              { status: 504, retryable: true }
            )
          );
        } else {
          reject(
            new AppError(
              ERROR_CODES.REQUEST_ABORTED,
              "Tool execution was cancelled.",
              { status: 499, retryable: false }
            )
          );
        }
      },
      { once: true }
    );
  });

  return Promise.race([Promise.resolve().then(() => fn(controller.signal)), timeoutPromise]).finally(
    () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    }
  );
}

/**
 * Validates and executes a single model-requested tool call with deduplication,
 * timeout enforcement, and safe model-facing error serialization.
 */
export async function executeToolCall({
  call,
  registry,
  permittedToolNames,
  context = {},
  toolConfig = getToolConfig(),
  seenCallSignatures = new Set(),
}) {
  const callId = call?.call_id || call?.id || "";
  const toolName = call?.name || "";

  let tool;
  let args;

  try {
    const validated = validateToolCallRequest({
      name: toolName,
      rawArguments: call?.arguments,
      registry,
      permittedToolNames,
    });
    tool = validated.tool;
    args = validated.args;
  } catch (validationErr) {
    const safeErr = normalizeError(validationErr);
    return {
      ok: false,
      skipped: false,
      callId,
      toolName,
      args: {},
      error: safeErr,
      outputForModel: JSON.stringify({
        error: true,
        code: safeErr.code,
        message: safeErr.message,
        instruction:
          "The tool call arguments were invalid. Answer the user without making invalid tool calls.",
      }),
    };
  }

  const signature = createToolSignature(tool.name, args);
  if (seenCallSignatures.has(signature)) {
    return {
      ok: false,
      skipped: true,
      callId,
      toolName: tool.name,
      args,
      error: {
        code: ERROR_CODES.TOOL_LIMIT_EXCEEDED,
        message: "Duplicate tool call prevented within the same turn.",
      },
      outputForModel: JSON.stringify({
        skipped: true,
        reason:
          "This exact search query was already executed during the current turn. Reuse earlier results instead of repeating the same call.",
      }),
    };
  }
  seenCallSignatures.add(signature);

  const timeoutMs = tool.timeoutMs || toolConfig.toolTimeoutMs || 15000;

  try {
    const rawResult = await runWithTimeout(
      (toolSignal) =>
        tool.handler(args, {
          ...context,
          signal: toolSignal,
        }),
      timeoutMs,
      context.signal
    );

    const outputForModel =
      typeof tool.formatForModel === "function"
        ? tool.formatForModel(rawResult, toolConfig.maxToolResultChars)
        : JSON.stringify(rawResult).slice(0, toolConfig.maxToolResultChars || 10000);

    return {
      ok: true,
      skipped: false,
      callId,
      toolName: tool.name,
      displayName: tool.displayName || tool.name,
      statusMessage: tool.statusMessage || `Running ${tool.name}...`,
      args,
      result: rawResult,
      outputForModel,
    };
  } catch (error) {
    if (context.signal?.aborted || isAbortError(error)) {
      throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Tool execution cancelled.", {
        status: 499,
        retryable: false,
      });
    }

    const safeErr = normalizeError(error);
    return {
      ok: false,
      skipped: false,
      callId,
      toolName: tool.name,
      displayName: tool.displayName || tool.name,
      args,
      error: {
        code: safeErr.code,
        message: safeErr.message,
      },
      outputForModel: JSON.stringify({
        error: true,
        code: safeErr.code,
        message: safeErr.message,
        instruction:
          "The external search tool failed or is unavailable. Answer honestly using your general knowledge where reliable, or clearly explain that live external data could not be retrieved right now.",
      }),
    };
  }
}

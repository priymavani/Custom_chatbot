import "server-only";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const SENSITIVE_PATTERN = /\b(gsk_[a-zA-Z0-9]{10,}|sk-[a-zA-Z0-9_-]{10,}|mongodb\+srv:\/\/\S+)\b/i;

export function parseToolArgumentsJson(rawArguments) {
  if (rawArguments && typeof rawArguments === "object" && !Array.isArray(rawArguments)) {
    return rawArguments;
  }

  if (typeof rawArguments !== "string") {
    throw new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      "Tool arguments must be a JSON object.",
      { status: 400, retryable: false }
    );
  }

  const trimmed = rawArguments.trim();
  if (!trimmed) {
    throw new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      "Tool arguments cannot be empty.",
      { status: 400, retryable: false }
    );
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Arguments must decode to an object");
    }
    return parsed;
  } catch {
    throw new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      "Model provided malformed JSON tool arguments.",
      { status: 400, retryable: false }
    );
  }
}

export function sanitizeToolQueryValue(query) {
  const cleaned = String(query || "").replace(/\s+/g, " ").trim();
  if (SENSITIVE_PATTERN.test(cleaned)) {
    throw new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      "Search query contains disallowed credential-like content.",
      { status: 400, retryable: false }
    );
  }
  return cleaned;
}

export function validateToolCallRequest({
  name,
  rawArguments,
  registry,
  permittedToolNames = null,
}) {
  if (!name || typeof name !== "string") {
    throw new AppError(ERROR_CODES.TOOL_VALIDATION_ERROR, "Tool name is missing.", {
      status: 400,
      retryable: false,
    });
  }

  const tool = registry.getTool(name);
  if (!tool) {
    throw new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      `Tool '${name}' is not registered.`,
      { status: 400, retryable: false }
    );
  }

  if (permittedToolNames && !permittedToolNames.has(tool.name)) {
    throw new AppError(
      ERROR_CODES.SEARCH_NOT_ALLOWED,
      `Tool '${name}' is not permitted for this request.`,
      { status: 403, retryable: false }
    );
  }

  const parsedArgs = parseToolArgumentsJson(rawArguments);
  if (parsedArgs.query !== undefined) {
    parsedArgs.query = sanitizeToolQueryValue(parsedArgs.query);
  }

  if (tool.argsSchema) {
    const validated = tool.argsSchema.safeParse(parsedArgs);
    if (!validated.success) {
      const issue = validated.error.issues[0];
      throw new AppError(
        ERROR_CODES.TOOL_VALIDATION_ERROR,
        issue?.message || `Invalid arguments for tool '${name}'.`,
        { status: 400, retryable: false }
      );
    }
    return { tool, args: validated.data };
  }

  return { tool, args: parsedArgs };
}

export function createToolSignature(name, args) {
  const query = typeof args?.query === "string" ? args.query.trim().toLowerCase() : "";
  return `${name}:${query || JSON.stringify(args || {})}`;
}

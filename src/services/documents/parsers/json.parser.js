import "server-only";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const MAX_JSON_DEPTH = 24;

function measureJsonDepth(value, current = 0) {
  if (current > MAX_JSON_DEPTH) return current;
  if (value === null || typeof value !== "object") return current;
  let deepest = current;
  const items = Array.isArray(value) ? value : Object.values(value);
  for (let i = 0; i < Math.min(items.length, 500); i += 1) {
    const d = measureJsonDepth(items[i], current + 1);
    if (d > deepest) deepest = d;
    if (deepest > MAX_JSON_DEPTH) return deepest;
  }
  return deepest;
}

export async function parseJsonBuffer(
  buffer,
  { maxCharacters = 500000 } = {}
) {
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch (error) {
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Invalid JSON file: unable to parse JSON syntax.",
      { status: 422, retryable: false, cause: error }
    );
  }

  const depth = measureJsonDepth(parsed, 0);
  if (depth > MAX_JSON_DEPTH) {
    throw new AppError(
      ERROR_CODES.DOCUMENT_TOO_LARGE,
      `JSON nesting exceeds safe depth limit (${MAX_JSON_DEPTH} levels).`,
      { status: 413, retryable: false }
    );
  }

  const formatted = JSON.stringify(parsed, null, 2);
  const warnings = [];
  let isTruncated = false;
  let effectiveText = formatted;

  if (formatted.length > maxCharacters) {
    effectiveText = formatted.slice(0, maxCharacters);
    isTruncated = true;
    warnings.push(`JSON content was truncated at ${maxCharacters} characters.`);
  }

  const lines = effectiveText.split("\n");
  return {
    parserType: "json",
    pageCount: null,
    metadata: {
      rootType: Array.isArray(parsed) ? "array" : typeof parsed,
    },
    segments: [
      {
        text: effectiveText,
        pageStart: null,
        pageEnd: null,
        sectionTitle: Array.isArray(parsed)
          ? `JSON Array (${parsed.length} items)`
          : "JSON Document",
        lineStart: 1,
        lineEnd: lines.length,
      },
    ],
    extractedCharacterCount: effectiveText.length,
    isTruncated,
    warnings,
    csvSummary: null,
  };
}

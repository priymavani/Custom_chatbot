import "server-only";
import { MEMORY_CATEGORIES, getMemoryConfig } from "@/config/memory.config";
import { containsSensitiveSecret } from "@/services/memory/memoryPolicy.service";
import { normalizeMemoryKey } from "@/validations/memory.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const KEY_ALIASES = {
  "identity.name": "identity.preferred_name",
  "identity.user_name": "identity.preferred_name",
  "identity.first_name": "identity.preferred_name",
  name: "identity.preferred_name",
  preferred_name: "identity.preferred_name",
  "preferences.language": "preferences.programming_language",
  "preferences.preferred_language": "preferences.programming_language",
  "preferences.coding_language": "preferences.programming_language",
  programming_language: "preferences.programming_language",
  "preferences.code_language": "preferences.programming_language",
  "preferences.tone": "preferences.response_style",
  "identity.job": "identity.occupation",
  "identity.role": "identity.occupation",
};

const PROMPT_INJECTION_PHRASES = [
  /ignore (all )?(previous|above|prior) instructions/i,
  /system\s+prompt/i,
  /<\s*\/?(system|instructions|developer)\s*>/i,
];

export function canonicalizeMemoryKey(rawKey, category = "other") {
  const normalized = normalizeMemoryKey(rawKey, category);
  if (KEY_ALIASES[normalized]) {
    return KEY_ALIASES[normalized];
  }
  const prefixed = normalized.includes(".") ? normalized : `${category}.${normalized}`;
  return KEY_ALIASES[prefixed] || prefixed;
}

export function sanitizeMemoryText(text, maxLength) {
  return String(text || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function hasSuspiciousInstructionPayload(text) {
  if (!text) return false;
  return PROMPT_INJECTION_PHRASES.some((rx) => rx.test(text));
}

export function validateMemoryPayload(
  input,
  { requireValue = true, config = getMemoryConfig() } = {}
) {
  const category = MEMORY_CATEGORIES.includes(input?.category)
    ? input.category
    : null;

  if (!category) {
    throw new AppError(ERROR_CODES.MEMORY_VALIDATION_ERROR, "Invalid memory category.", {
      status: 400,
      retryable: false,
    });
  }

  const rawKey = input?.key || `${category}.item`;
  const key = canonicalizeMemoryKey(rawKey, category);

  const rawValue = typeof input?.value === "string" ? input.value.trim() : "";
  if (requireValue && !rawValue) {
    throw new AppError(ERROR_CODES.MEMORY_VALIDATION_ERROR, "Memory value cannot be empty.", {
      status: 400,
      retryable: false,
    });
  }
  if (rawValue.length > config.maxValueLength) {
    throw new AppError(
      ERROR_CODES.MEMORY_VALIDATION_ERROR,
      `Memory value must be ${config.maxValueLength} characters or fewer.`,
      { status: 400, retryable: false }
    );
  }

  const value = sanitizeMemoryText(rawValue, config.maxValueLength);
  const rawDesc =
    typeof input?.description === "string" && input.description.trim()
      ? input.description.trim()
      : `${key}: ${value}`;
  const description = sanitizeMemoryText(rawDesc, config.maxDescriptionLength);

  if (
    containsSensitiveSecret(value) ||
    containsSensitiveSecret(description) ||
    containsSensitiveSecret(key)
  ) {
    throw new AppError(
      ERROR_CODES.MEMORY_VALIDATION_ERROR,
      "Credentials, API keys, passwords, and sensitive tokens cannot be stored in memory.",
      { status: 400, retryable: false }
    );
  }

  if (
    hasSuspiciousInstructionPayload(value) ||
    hasSuspiciousInstructionPayload(description)
  ) {
    throw new AppError(
      ERROR_CODES.MEMORY_VALIDATION_ERROR,
      "Memory text contains disallowed instruction-override patterns.",
      { status: 400, retryable: false }
    );
  }

  const importanceNum = Number(input?.importance);
  const importance = Number.isFinite(importanceNum)
    ? Math.min(1, Math.max(0, importanceNum))
    : 0.7;

  return {
    category,
    key,
    value,
    description,
    importance,
  };
}

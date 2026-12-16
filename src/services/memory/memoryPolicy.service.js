import "server-only";
import { getMemoryConfig } from "@/config/memory.config";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const SENSITIVE_PATTERNS = [
  /\b(gsk_[a-zA-Z0-9_-]{10,}|sk-[a-zA-Z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\bmongodb(\+srv)?:\/\/\S+/i,
  /\b(password|passcode|pin|secret_key|api_key|access_token|refresh_token|bearer)\s*[:=]\s*\S+/i,
  /\b(?:\d[ -]*?){13,19}\b/, // Credit-card-like numeric sequences
];

const HYPOTHETICAL_PATTERNS = [
  /^(imagine|suppose|pretend|let'?s say|hypothetically|for example)\b/i,
  /\b(for this example only|just for this question|roleplay)\b/i,
];

const EXPLICIT_FORGET_PATTERN =
  /\b(forget|delete|remove|erase|clear|stop remembering)\b/i;

export function containsSensitiveSecret(text) {
  if (!text || typeof text !== "string") return false;
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function looksHypothetical(text) {
  if (!text || typeof text !== "string") return false;
  return HYPOTHETICAL_PATTERNS.some((pattern) => pattern.test(text.trim()));
}

export function hasExplicitForgetIntent(text) {
  if (!text || typeof text !== "string") return false;
  return EXPLICIT_FORGET_PATTERN.test(text);
}

/**
 * Evaluates whether persistent memory retrieval/usage is permitted for this context.
 */
export function canUseMemory({
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  memoryConfig = getMemoryConfig(),
} = {}) {
  const cfg = memoryConfig || getMemoryConfig();
  if (!cfg.enabled) {
    return { allowed: false, reason: "MEMORY_GLOBALLY_DISABLED" };
  }
  if (isTemporary) {
    return { allowed: false, reason: "TEMPORARY_CHAT" };
  }
  if (ownerType === "guest" && !cfg.guestPersistentMemoryEnabled) {
    return { allowed: false, reason: "GUEST_NOT_PERMITTED" };
  }
  if (userPreferences?.memoryEnabled === false) {
    return { allowed: false, reason: "USER_MEMORY_DISABLED" };
  }
  return { allowed: true, reason: null };
}

export function canAutoExtractMemory({
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  memoryConfig = getMemoryConfig(),
} = {}) {
  const cfg = memoryConfig || getMemoryConfig();
  const base = canUseMemory({
    ownerType,
    isTemporary,
    userPreferences,
    memoryConfig: cfg,
  });
  if (!base.allowed) {
    return base;
  }
  if (!cfg.autoExtractionEnabled) {
    return { allowed: false, reason: "AUTO_EXTRACTION_GLOBALLY_DISABLED" };
  }
  if (userPreferences?.automaticMemoryEnabled === false) {
    return { allowed: false, reason: "USER_AUTO_EXTRACTION_DISABLED" };
  }
  return { allowed: true, reason: null };
}

export function assertMemoryAccessAllowed({
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  requireAuto = false,
  memoryConfig = getMemoryConfig(),
} = {}) {
  const cfg = memoryConfig || getMemoryConfig();
  const check = requireAuto
    ? canAutoExtractMemory({ ownerType, isTemporary, userPreferences, memoryConfig: cfg })
    : canUseMemory({ ownerType, isTemporary, userPreferences, memoryConfig: cfg });

  if (!check.allowed) {
    let message = "Persistent memory is disabled for this session.";
    if (check.reason === "USER_MEMORY_DISABLED") {
      message = "Saved memory is disabled in your account settings.";
    } else if (check.reason === "TEMPORARY_CHAT") {
      message = "Saved memory is disabled while Temporary Chat is active.";
    } else if (check.reason === "GUEST_NOT_PERMITTED") {
      message = "Log in or create an account to use persistent saved memory.";
    }

    throw new AppError(ERROR_CODES.MEMORY_DISABLED, message, {
      status: 403,
      retryable: false,
    });
  }
}

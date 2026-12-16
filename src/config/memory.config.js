import "server-only";

export const MEMORY_CATEGORIES = [
  "identity",
  "preferences",
  "education",
  "skills",
  "projects",
  "goals",
  "custom_instructions",
  "other",
];

export const MEMORY_SOURCES = ["automatic", "explicit", "manual"];
export const MEMORY_STATUSES = ["active", "inactive"];
export const MEMORY_EVENT_ACTIONS = [
  "created",
  "updated",
  "deleted",
  "disabled",
  "enabled",
  "accessed",
];

export const MEMORY_CATEGORY_LABELS = {
  identity: "Identity",
  preferences: "Preferences",
  education: "Education",
  skills: "Skills",
  projects: "Projects",
  goals: "Goals",
  custom_instructions: "Custom Instructions",
  other: "Other",
};

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === "") return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return defaultValue;
}

function parsePositiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const num = Number.parseInt(value, 10);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function getMemoryConfig() {
  const memoryEnabled = parseBoolean(process.env.MEMORY_ENABLED, true);
  const autoExtractionFlag = parseBoolean(
    process.env.MEMORY_AUTO_EXTRACTION_ENABLED,
    true
  );

  return {
    enabled: memoryEnabled,
    autoExtractionEnabled: memoryEnabled && autoExtractionFlag,
    maxItemsPerUser: parsePositiveInt(process.env.MEMORY_MAX_ITEMS_PER_USER, 100, {
      min: 1,
      max: 1000,
    }),
    maxValueLength: parsePositiveInt(process.env.MEMORY_MAX_VALUE_LENGTH, 1000, {
      min: 50,
      max: 5000,
    }),
    maxDescriptionLength: 400,
    maxRetrievedItems: parsePositiveInt(process.env.MEMORY_MAX_RETRIEVED_ITEMS, 10, {
      min: 1,
      max: 50,
    }),
    contextTokenBudget: parsePositiveInt(process.env.MEMORY_CONTEXT_TOKEN_BUDGET, 600, {
      min: 100,
      max: 3000,
    }),
    extractionMaxOutputTokens: parsePositiveInt(
      process.env.MEMORY_EXTRACTION_MAX_OUTPUT_TOKENS,
      512,
      { min: 128, max: 2048 }
    ),
    extractionTimeoutMs: parsePositiveInt(
      process.env.MEMORY_EXTRACTION_TIMEOUT_MS,
      10000,
      { min: 1000, max: 30000 }
    ),
    extractionMaxAttempts: parsePositiveInt(
      process.env.MEMORY_EXTRACTION_MAX_ATTEMPTS,
      1,
      { min: 1, max: 3 }
    ),
    guestPersistentMemoryEnabled: parseBoolean(
      process.env.GUEST_PERSISTENT_MEMORY_ENABLED,
      false
    ),
    temporaryChatEnabled: parseBoolean(process.env.TEMPORARY_CHAT_ENABLED, true),
    temporaryChatTtlHours: parsePositiveInt(
      process.env.TEMPORARY_CHAT_TTL_HOURS,
      24,
      { min: 1, max: 168 }
    ),
    eventRetentionDays: parsePositiveInt(process.env.MEMORY_EVENT_RETENTION_DAYS, 90, {
      min: 7,
      max: 365,
    }),
  };
}

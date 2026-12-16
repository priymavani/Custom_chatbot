import "server-only";

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return defaultValue;
  }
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

export const SUPPORTED_FILE_FORMATS = {
  pdf: {
    extension: "pdf",
    label: "PDF Document",
    mimeTypes: ["application/pdf"],
    parserType: "pdf",
  },
  docx: {
    extension: "docx",
    label: "Word Document",
    mimeTypes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    parserType: "docx",
  },
  txt: {
    extension: "txt",
    label: "Text File",
    mimeTypes: ["text/plain"],
    parserType: "text",
  },
  csv: {
    extension: "csv",
    label: "CSV Spreadsheet",
    mimeTypes: ["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain"],
    parserType: "csv",
  },
  json: {
    extension: "json",
    label: "JSON Data",
    mimeTypes: ["application/json", "text/json", "text/plain"],
    parserType: "json",
  },
  md: {
    extension: "md",
    label: "Markdown",
    mimeTypes: ["text/markdown", "text/x-markdown", "text/plain"],
    parserType: "text",
  },
  js: {
    extension: "js",
    label: "JavaScript",
    mimeTypes: ["text/javascript", "application/javascript", "text/plain"],
    parserType: "text",
  },
  ts: {
    extension: "ts",
    label: "TypeScript",
    mimeTypes: ["text/typescript", "application/typescript", "text/plain"],
    parserType: "text",
  },
  py: {
    extension: "py",
    label: "Python",
    mimeTypes: ["text/x-python", "application/x-python-code", "text/plain"],
    parserType: "text",
  },
  java: {
    extension: "java",
    label: "Java",
    mimeTypes: ["text/x-java-source", "text/x-java", "text/plain"],
    parserType: "text",
  },
  c: {
    extension: "c",
    label: "C Source",
    mimeTypes: ["text/x-c", "text/x-csrc", "text/plain"],
    parserType: "text",
  },
  cpp: {
    extension: "cpp",
    label: "C++ Source",
    mimeTypes: ["text/x-c++src", "text/x-c++", "text/plain"],
    parserType: "text",
  },
  html: {
    extension: "html",
    label: "HTML",
    mimeTypes: ["text/html", "text/plain"],
    parserType: "text",
  },
  css: {
    extension: "css",
    label: "CSS",
    mimeTypes: ["text/css", "text/plain"],
    parserType: "text",
  },
};

export const SUPPORTED_EXTENSION_LIST = Object.keys(SUPPORTED_FILE_FORMATS);

export function getAttachmentConfig() {
  const maxSizeMb = parsePositiveInt(process.env.FILE_MAX_SIZE_MB, 10, {
    min: 1,
    max: 50,
  });
  const maxStorageMbPerUser = parsePositiveInt(
    process.env.FILE_MAX_STORAGE_MB_PER_USER,
    100,
    { min: 5, max: 2048 }
  );

  return {
    fileUploadEnabled: parseBoolean(process.env.FILE_UPLOAD_ENABLED, true),
    guestFileUploadEnabled: parseBoolean(process.env.GUEST_FILE_UPLOAD_ENABLED, false),
    maxSizeMb,
    maxSizeBytes: maxSizeMb * 1024 * 1024,
    maxCountPerMessage: parsePositiveInt(process.env.FILE_MAX_COUNT_PER_MESSAGE, 3, {
      min: 1,
      max: 10,
    }),
    maxStorageMbPerUser,
    maxStorageBytesPerUser: maxStorageMbPerUser * 1024 * 1024,
    maxExtractedCharacters: parsePositiveInt(
      process.env.FILE_MAX_EXTRACTED_CHARACTERS,
      500000,
      { min: 10000, max: 2000000 }
    ),
    documentProcessingEnabled: parseBoolean(
      process.env.DOCUMENT_PROCESSING_ENABLED,
      true
    ),
    documentMaxPages: parsePositiveInt(process.env.DOCUMENT_MAX_PAGES, 150, {
      min: 1,
      max: 1000,
    }),
    documentProcessingTimeoutMs: parsePositiveInt(
      process.env.DOCUMENT_PROCESSING_TIMEOUT_MS,
      30000,
      { min: 2000, max: 120000 }
    ),
    documentChunkTokens: parsePositiveInt(process.env.DOCUMENT_CHUNK_TOKENS, 400, {
      min: 100,
      max: 1200,
    }),
    documentChunkOverlapTokens: parsePositiveInt(
      process.env.DOCUMENT_CHUNK_OVERLAP_TOKENS,
      60,
      { min: 0, max: 300 }
    ),
    documentMaxChunks: parsePositiveInt(process.env.DOCUMENT_MAX_CHUNKS, 150, {
      min: 10,
      max: 1000,
    }),
    documentRagEnabled: parseBoolean(process.env.DOCUMENT_RAG_ENABLED, true),
    documentRetrievalTopK: parsePositiveInt(process.env.DOCUMENT_RETRIEVAL_TOP_K, 5, {
      min: 1,
      max: 15,
    }),
    documentContextTokenBudget: parsePositiveInt(
      process.env.DOCUMENT_CONTEXT_TOKEN_BUDGET,
      1200,
      { min: 200, max: 4000 }
    ),
    abandonedUploadTtlHours: 24,
  };
}

export function getFeatureAndLimitsConfig() {
  return {
    chatSharingEnabled: parseBoolean(process.env.CHAT_SHARING_ENABLED, false),
    chatExportEnabled: parseBoolean(process.env.CHAT_EXPORT_ENABLED, true),
    customInstructionsEnabled: parseBoolean(process.env.CUSTOM_INSTRUCTIONS_ENABLED, true),
    adminDashboardEnabled: parseBoolean(process.env.ADMIN_DASHBOARD_ENABLED, true),
    userDailyAiRequestLimit: parsePositiveInt(
      process.env.USER_DAILY_AI_REQUEST_LIMIT,
      50,
      { min: 1, max: 10000 }
    ),
    userDailySearchLimit: parsePositiveInt(process.env.USER_DAILY_SEARCH_LIMIT, 5, {
      min: 0,
      max: 500,
    }),
    globalDailyAiRequestLimit: parsePositiveInt(
      process.env.GLOBAL_DAILY_AI_REQUEST_LIMIT,
      500,
      { min: 1, max: 100000 }
    ),
    maintenanceSecret: String(process.env.MAINTENANCE_SECRET || "").trim(),
    usageLogRetentionDays: parsePositiveInt(process.env.USAGE_LOG_RETENTION_DAYS, 30, {
      min: 1,
      max: 365,
    }),
    appUrl: String(process.env.APP_URL || "http://localhost:3000").trim(),
  };
}

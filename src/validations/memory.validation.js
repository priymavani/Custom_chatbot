import { z } from "zod";
import {
  MEMORY_CATEGORIES,
  MEMORY_STATUSES,
} from "@/config/memory.config";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export function normalizeMemoryKey(rawKey, category = "other") {
  const base = String(rawKey || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/[._-]{2,}/g, ".")
    .replace(/^[._-]+|[._-]+$/g, "");

  if (!base) {
    return `${category}.item`;
  }

  const safe = base.slice(0, 120).replace(/^[._-]+|[._-]+$/g, "");
  return safe.length >= 2 ? safe : `${category}.item`;
}

export const createMemorySchema = z
  .object({
    category: z.enum(MEMORY_CATEGORIES, {
      error: "Invalid memory category.",
    }),
    key: z
      .string()
      .trim()
      .min(2, "Memory key must be at least 2 characters.")
      .max(120, "Memory key must be 120 characters or fewer.")
      .optional(),
    value: z
      .string({ error: "Memory value is required." })
      .trim()
      .min(1, "Memory value cannot be empty.")
      .max(1000, "Memory value must be 1000 characters or fewer."),
    description: z
      .string()
      .trim()
      .min(1, "Memory description cannot be empty.")
      .max(400, "Memory description must be 400 characters or fewer.")
      .optional(),
    importance: z.number().min(0).max(1).optional().default(0.75),
  })
  .strict();

export const updateMemorySchema = z
  .object({
    category: z.enum(MEMORY_CATEGORIES).optional(),
    value: z
      .string()
      .trim()
      .min(1, "Memory value cannot be empty.")
      .max(1000, "Memory value must be 1000 characters or fewer.")
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, "Memory description cannot be empty.")
      .max(400, "Memory description must be 400 characters or fewer.")
      .optional(),
    importance: z.number().min(0).max(1).optional(),
    status: z.enum(MEMORY_STATUSES).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.category !== undefined ||
      data.value !== undefined ||
      data.description !== undefined ||
      data.importance !== undefined ||
      data.status !== undefined,
    { message: "At least one memory field must be updated." }
  );

export const listMemoriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  category: z.enum(["all", ...MEMORY_CATEGORIES]).default("all"),
  status: z.enum(["all", ...MEMORY_STATUSES]).default("active"),
  search: z.string().trim().max(120).optional().default(""),
});

export const deleteAllMemoriesSchema = z
  .object({
    confirm: z.literal(true, {
      error: "Explicit confirmation is required to delete all memories.",
    }),
  })
  .strict();

export const memorySettingsSchema = z
  .object({
    memoryEnabled: z.boolean().optional(),
    automaticMemoryEnabled: z.boolean().optional(),
    crossChatHistoryEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.memoryEnabled !== undefined ||
      data.automaticMemoryEnabled !== undefined ||
      data.crossChatHistoryEnabled !== undefined,
    {
      message: "Provide memoryEnabled, automaticMemoryEnabled, or crossChatHistoryEnabled.",
    }
  );

export const extractionOperationSchema = z
  .object({
    action: z.enum(["upsert", "delete"]),
    category: z.enum(MEMORY_CATEGORIES),
    key: z.string().trim().min(2).max(120),
    value: z.string().trim().max(1000).default(""),
    description: z.string().trim().max(400).default(""),
    importance: z.number().min(0).max(1).default(0.7),
  })
  .strict();

export const extractionOutputSchema = z
  .object({
    operations: z.array(extractionOperationSchema).max(5),
  })
  .strict();

export function parseMemoryInput(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError(
      ERROR_CODES.MEMORY_VALIDATION_ERROR,
      issue?.message || "Invalid memory payload.",
      { status: 400, retryable: false }
    );
  }
  return result.data;
}

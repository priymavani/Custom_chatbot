import { z } from "zod";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const MAX_MESSAGE_CHARS = 16000;

const textBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

export const messageContentInputSchema = z.union([
  z.string(),
  z.array(textBlockSchema).min(1, "Message content blocks cannot be empty."),
]);

export function extractTextFromBlocks(content) {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n");
  }
  return "";
}

export function normalizeToTextBlocks(content) {
  const text = extractTextFromBlocks(content).trim();
  return [{ type: "text", text }];
}

export const createConversationSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title cannot be empty.")
      .max(120, "Title must be 120 characters or fewer.")
      .optional(),
  })
  .strict();

export const updateConversationSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title cannot be empty.")
      .max(120, "Title must be 120 characters or fewer.")
      .optional(),
    isPinned: z.boolean().optional(),
    isArchived: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.isPinned !== undefined ||
      data.isArchived !== undefined,
    {
      message: "At least one update field (title, isPinned, isArchived) is required.",
    }
  );

export const listConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(120).optional().default(""),
  archived: z.enum(["true", "false", "all"]).default("false"),
  sort: z.enum(["recent", "oldest"]).default("recent"),
});

export const listMessagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const editMessageBodySchema = z
  .object({
    content: messageContentInputSchema,
    searchMode: z.enum(["auto", "web", "images", "none"]).optional().default("auto"),
    requestId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/, "Invalid requestId format.")
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const text = extractTextFromBlocks(data.content).trim();
    if (!text) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "Edited message cannot be empty.",
      });
    } else if (text.length > MAX_MESSAGE_CHARS) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: `Message exceeds the maximum length of ${MAX_MESSAGE_CHARS} characters.`,
      });
    }
  });

export const regenerateBodySchema = z
  .object({
    searchMode: z.enum(["auto", "web", "images", "none"]).optional().default("auto"),
    requestId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/, "Invalid requestId format.")
      .optional(),
  })
  .strict();

export function parseValidation(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      firstIssue?.message || "Invalid request parameters.",
      { status: 400, retryable: false }
    );
  }
  return result.data;
}

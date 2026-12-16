import { z } from "zod";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const ALLOWED_CLIENT_ROLES = ["user", "assistant"];
export const ALLOWED_SEARCH_MODES = ["auto", "web", "images", "none"];
export const DEFAULT_MAX_MESSAGE_LENGTH = 16000;
export const DEFAULT_MAX_MESSAGES = 100;

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

const textBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

const contentSchema = z.union([
  z.string(),
  z.array(textBlockSchema).min(1, "Message content blocks cannot be empty."),
]);

export function extractMessageText(content) {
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

export function createChatRequestSchema({
  maxMessageLength = DEFAULT_MAX_MESSAGE_LENGTH,
} = {}) {
  return z
    .object({
      conversationId: z
        .union([
          z
            .string()
            .trim()
            .regex(OBJECT_ID_REGEX, "Invalid conversationId format."),
          z.null(),
        ])
        .optional()
        .default(null),
      message: z
        .object({
          content: contentSchema,
        })
        .strict(),
      searchMode: z
        .enum(ALLOWED_SEARCH_MODES, {
          error: "Invalid searchMode. Must be one of auto, web, images, or none.",
        })
        .optional()
        .default("auto"),
      isTemporary: z.boolean().optional().default(false),
      attachmentIds: z
        .array(
          z
            .string()
            .trim()
            .regex(OBJECT_ID_REGEX, "Invalid attachmentId format.")
        )
        .max(10, "Too many attachments in a single message.")
        .optional()
        .default([]),
      requestId: z
        .string({ error: "requestId is required for idempotency." })
        .trim()
        .min(1, "requestId cannot be empty.")
        .max(128, "requestId must be 128 characters or fewer.")
        .regex(
          /^[a-zA-Z0-9_-]+$/,
          "requestId may only contain letters, numbers, hyphens, and underscores."
        ),
    })
    .strict()
    .superRefine((data, ctx) => {
      const text = extractMessageText(data.message.content);
      if (!text.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["message", "content"],
          message: "Message content cannot be empty.",
        });
      } else if (text.length > maxMessageLength) {
        ctx.addIssue({
          code: "custom",
          path: ["message", "content"],
          message: `Message exceeds the maximum allowed length of ${maxMessageLength} characters.`,
        });
      }
    });
}

/**
 * Validates and normalizes an incoming Phase 2 POST /api/chat payload.
 * Rejects client-supplied history, userId, system instructions, or model overrides.
 */
export function validateChatRequest(payload, limits = {}) {
  const schema = createChatRequestSchema(limits);
  const result = schema.safeParse(payload);

  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const message = firstIssue?.message || "Invalid chat request payload.";
    throw new AppError(ERROR_CODES.INVALID_REQUEST, message, {
      status: 400,
      retryable: false,
    });
  }

  const text = extractMessageText(result.data.message.content).trim();

  return {
    conversationId: result.data.conversationId || null,
    requestId: result.data.requestId,
    searchMode: result.data.searchMode || "auto",
    isTemporary: Boolean(result.data.isTemporary),
    attachmentIds: Array.from(new Set(result.data.attachmentIds || [])),
    message: {
      role: "user",
      text,
      content: [{ type: "text", text }],
    },
  };
}

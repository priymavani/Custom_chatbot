import { z } from "zod";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const ALLOWED_CLIENT_ROLES = ["user", "assistant"];
export const DEFAULT_MAX_MESSAGE_LENGTH = 16000;
export const DEFAULT_MAX_MESSAGES = 100;

const textBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

const contentSchema = z.union([
  z.string(),
  z.array(textBlockSchema).min(1, "Message content blocks cannot be empty."),
]);

const chatMessageSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  role: z.enum(["user", "assistant"], {
    error: "Only 'user' and 'assistant' message roles are accepted.",
  }),
  content: contentSchema,
});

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
  maxMessages = DEFAULT_MAX_MESSAGES,
} = {}) {
  return z
    .object({
      conversationId: z
        .string()
        .trim()
        .min(1, "conversationId is required.")
        .max(128, "conversationId must be 128 characters or fewer.")
        .regex(
          /^[a-zA-Z0-9_-]+$/,
          "conversationId may only contain letters, numbers, hyphens, and underscores."
        ),
      messages: z
        .array(chatMessageSchema)
        .min(1, "At least one message is required.")
        .max(maxMessages, `At most ${maxMessages} messages may be sent per request.`),
    })
    .superRefine((data, ctx) => {
      data.messages.forEach((message, index) => {
        const text = extractMessageText(message.content);
        if (!text.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["messages", index, "content"],
            message: "Message content cannot be empty.",
          });
        } else if (text.length > maxMessageLength) {
          ctx.addIssue({
            code: "custom",
            path: ["messages", index, "content"],
            message: `Message exceeds the maximum allowed length of ${maxMessageLength} characters.`,
          });
        }
      });

      const lastMessage = data.messages[data.messages.length - 1];
      if (lastMessage && lastMessage.role !== "user") {
        ctx.addIssue({
          code: "custom",
          path: ["messages", data.messages.length - 1, "role"],
          message: "The final message in the request must have role 'user'.",
        });
      }
    });
}

/**
 * Validates and normalizes an incoming POST /api/chat payload.
 * Rejects client-supplied system/developer roles and oversized inputs.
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

  return {
    conversationId: result.data.conversationId,
    messages: result.data.messages.map((msg, idx) => ({
      id: msg.id || `msg_${idx + 1}`,
      role: msg.role,
      content: extractMessageText(msg.content).trim(),
    })),
  };
}

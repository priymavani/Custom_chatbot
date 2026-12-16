import { z } from "zod";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const MAX_BCRYPT_PASSWORD_BYTES = 72;
export const MIN_PASSWORD_LENGTH = 8;

function hasSafePasswordBytes(password) {
  return Buffer.byteLength(String(password), "utf8") <= MAX_BCRYPT_PASSWORD_BYTES;
}

export const registerSchema = z
  .object({
    name: z
      .string({ error: "Full name is required." })
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(80, "Full name must be 80 characters or fewer."),
    email: z
      .string({ error: "Email address is required." })
      .trim()
      .toLowerCase()
      .email("Please enter a valid email address.")
      .max(254, "Email address must be 254 characters or fewer."),
    password: z
      .string({ error: "Password is required." })
      .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      .refine(
        hasSafePasswordBytes,
        `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`
      ),
    confirmPassword: z.string({ error: "Please confirm your password." }),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const loginSchema = z
  .object({
    email: z
      .string({ error: "Email address is required." })
      .trim()
      .toLowerCase()
      .email("Please enter a valid email address.")
      .max(254, "Email address must be 254 characters or fewer."),
    password: z
      .string({ error: "Password is required." })
      .min(1, "Password is required.")
      .refine(
        hasSafePasswordBytes,
        `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`
      ),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Display name must be at least 2 characters.")
      .max(80, "Display name must be 80 characters or fewer.")
      .optional(),
    avatarUrl: z
      .union([
        z
          .string()
          .trim()
          .max(500, "Avatar URL is too long.")
          .refine((url) => {
            try {
              const parsed = new URL(url);
              return parsed.protocol === "https:" || parsed.protocol === "http:";
            } catch {
              return false;
            }
          }, "Avatar URL must be a valid HTTP or HTTPS URL."),
        z.null(),
      ])
      .optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.avatarUrl !== undefined, {
    message: "At least one profile field must be provided.",
  });

export const updateSettingsSchema = z
  .object({
    theme: z.enum(["light", "dark", "system"]).optional(),
    preferredLanguage: z
      .string()
      .trim()
      .min(2, "Preferred language must be at least 2 characters.")
      .max(32, "Preferred language must be 32 characters or fewer.")
      .regex(/^[a-zA-Z-]+$/, "Preferred language contains invalid characters.")
      .optional(),
    memoryEnabled: z.boolean().optional(),
    automaticMemoryEnabled: z.boolean().optional(),
    crossChatHistoryEnabled: z.boolean().optional(),
    customInstructions: z
      .string()
      .trim()
      .max(1500, "Custom instructions must be 1500 characters or fewer.")
      .optional(),
    responseStyle: z.enum(["balanced", "concise", "detailed", "technical"]).optional(),
    applyCustomInstructionsInTemp: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.theme !== undefined ||
      data.preferredLanguage !== undefined ||
      data.memoryEnabled !== undefined ||
      data.automaticMemoryEnabled !== undefined ||
      data.crossChatHistoryEnabled !== undefined ||
      data.customInstructions !== undefined ||
      data.responseStyle !== undefined ||
      data.applyCustomInstructionsInTemp !== undefined,
    {
      message: "At least one settings field must be provided.",
    }
  );

export function parseWithSchema(schema, payload, fallbackMessage = "Invalid request data.") {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      firstIssue?.message || fallbackMessage,
      { status: 400, retryable: false }
    );
  }
  return result.data;
}

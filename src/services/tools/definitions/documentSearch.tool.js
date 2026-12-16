import "server-only";
import { z } from "zod";
import { handleDocumentSearchTool } from "@/services/tools/handlers/documentSearch.handler";

export const documentSearchArgsSchema = z
  .object({
    query: z
      .string({ error: "Search query must be a string." })
      .trim()
      .min(1, "Search query cannot be empty.")
      .max(400, "Search query is too long."),
    attachmentIds: z
      .array(z.string().trim().regex(/^[a-fA-F0-9]{24}$/))
      .max(10)
      .optional(),
    limit: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const documentSearchToolDefinition = {
  name: "search_documents",
  description:
    "Search text chunks inside documents uploaded by the user in the active conversation. Returns verified excerpts with document source identifiers [D1], [D2], page numbers, sections, and line ranges.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Specific question or keyword query to search within attached documents.",
      },
      attachmentIds: {
        type: "array",
        items: { type: "string" },
        description: "Optional list of specific attachment IDs in this conversation.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 10,
        description: "Maximum number of relevant chunks to return (default 5).",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  strict: false,
  argsSchema: documentSearchArgsSchema,
  requiresAuth: true,
  isAvailable: ({
    ownerType = "user",
    attachmentConfig = null,
    hasReadyDocuments = false,
  } = {}) => {
    if (ownerType !== "user") return false;
    if (attachmentConfig && !attachmentConfig.documentRagEnabled) return false;
    return Boolean(hasReadyDocuments);
  },
  handler: handleDocumentSearchTool,
};

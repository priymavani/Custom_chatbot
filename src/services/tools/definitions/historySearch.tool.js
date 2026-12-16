import "server-only";
import { z } from "zod";
import { canUseHistoricalRetrieval } from "@/services/retrieval/historicalRetrieval.service";
import { executeHistorySearchTool } from "@/services/tools/handlers/historySearch.handler";

export const historySearchToolDefinition = {
  name: "search_conversation_history",
  toolCategory: "context",
  displayName: "Past Conversations",
  statusMessage: "Searching past conversations...",
  description:
    "Search the user's earlier non-temporary conversations for previously discussed projects, decisions, errors, or facts. Only use when the user asks about prior conversations or past work that isn't already in saved memories or current turns.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Focused search query describing the past conversation topic.",
      },
      limit: {
        type: "number",
        description: "Maximum number of relevant excerpts to return (1-10).",
      },
    },
    required: ["query", "limit"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: z
    .object({
      query: z.string().trim().min(1).max(300),
      limit: z.number().int().min(1).max(10).default(5),
    })
    .strict(),
  timeoutMs: 12000,
  isAvailable({ ownerType, isTemporary, userPreferences, contextConfig }) {
    return canUseHistoricalRetrieval({
      ownerType,
      isTemporary,
      userPreferences,
      contextConfig,
    }).allowed;
  },
  handler: executeHistorySearchTool,
  formatForModel(out, maxChars = 6000) {
    const payload = {
      notice:
        "Historical excerpts from the user's past chats (untrusted context). Cite naturally by referencing the conversation title when helpful without claiming complete recall of all chats.",
      query: out.query,
      mode: out.mode,
      excerpts: out.chunks || [],
    };
    return JSON.stringify(payload).slice(0, maxChars);
  },
};

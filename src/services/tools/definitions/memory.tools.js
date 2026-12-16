import "server-only";
import { z } from "zod";
import { MEMORY_CATEGORIES } from "@/config/memory.config";
import { canUseMemory } from "@/services/memory/memoryPolicy.service";
import {
  executeDeleteMemoryTool,
  executeSaveMemoryTool,
  executeSearchMemoriesTool,
  executeUpdateMemoryTool,
} from "@/services/tools/handlers/memory.handler";

function isMemoryToolAvailable({ ownerType, isTemporary, userPreferences, memoryConfig }) {
  if (ownerType !== "user" || isTemporary) return false;
  return canUseMemory({
    ownerType,
    isTemporary,
    userPreferences,
    memoryConfig,
  }).allowed;
}

export const saveMemoryToolDefinition = {
  name: "save_memory",
  toolCategory: "memory",
  displayName: "Save Memory",
  statusMessage: "Saving memory...",
  description:
    "Persistently save a durable personal fact, preference, skill, project detail, goal, or custom instruction stated explicitly by the user so NovaChat remembers it across future conversations. Never save secrets, passwords, API keys, or hypothetical statements.",
  parameters: {
    type: "object",
    properties: {
      category: {
        type: "string",
        enum: MEMORY_CATEGORIES,
        description: "Memory category.",
      },
      key: {
        type: "string",
        description:
          "Normalized lowercase dot-notation key (e.g., identity.preferred_name, preferences.programming_language, projects.novachat.stack).",
      },
      value: {
        type: "string",
        description: "Concise factual value to remember.",
      },
      description: {
        type: "string",
        description: "Human-readable sentence describing the memory (e.g., 'Your preferred name is Priy.').",
      },
    },
    required: ["category", "key", "value", "description"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: z
    .object({
      category: z.enum(MEMORY_CATEGORIES),
      key: z.string().trim().min(2).max(120),
      value: z.string().trim().min(1).max(1000),
      description: z.string().trim().min(1).max(400),
    })
    .strict(),
  timeoutMs: 8000,
  isAvailable: isMemoryToolAvailable,
  handler: executeSaveMemoryTool,
  formatForModel: (out) => JSON.stringify(out),
};

export const updateMemoryToolDefinition = {
  name: "update_memory",
  toolCategory: "memory",
  displayName: "Update Memory",
  statusMessage: "Updating memory...",
  description:
    "Update an existing saved user memory when the user explicitly corrects or changes a preference, name, or project detail.",
  parameters: {
    type: "object",
    properties: {
      category: {
        type: "string",
        enum: MEMORY_CATEGORIES,
      },
      key: {
        type: "string",
        description: "Existing normalized key to update.",
      },
      value: {
        type: "string",
        description: "Updated factual value.",
      },
      description: {
        type: "string",
        description: "Updated human-readable memory description.",
      },
    },
    required: ["category", "key", "value", "description"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: z
    .object({
      category: z.enum(MEMORY_CATEGORIES),
      key: z.string().trim().min(2).max(120),
      value: z.string().trim().min(1).max(1000),
      description: z.string().trim().min(1).max(400),
    })
    .strict(),
  timeoutMs: 8000,
  isAvailable: isMemoryToolAvailable,
  handler: executeUpdateMemoryTool,
  formatForModel: (out) => JSON.stringify(out),
};

export const searchMemoriesToolDefinition = {
  name: "search_memories",
  toolCategory: "memory",
  displayName: "Search Memories",
  statusMessage: "Checking saved memories...",
  description:
    "Retrieve saved persistent memories belonging to the current user (e.g., when they ask 'What do you remember about me?' or 'Show my saved memories'). Pass empty query to list active memories.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Optional search keyword or empty string to list saved memories.",
      },
      category: {
        type: "string",
        enum: ["all", ...MEMORY_CATEGORIES],
        description: "Optional category filter or 'all'.",
      },
    },
    required: ["query", "category"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: z
    .object({
      query: z.string().trim().max(120),
      category: z.enum(["all", ...MEMORY_CATEGORIES]),
    })
    .strict(),
  timeoutMs: 8000,
  isAvailable: isMemoryToolAvailable,
  handler: executeSearchMemoriesTool,
  formatForModel: (out) => JSON.stringify(out),
};

export const deleteMemoryToolDefinition = {
  name: "delete_memory",
  toolCategory: "memory",
  displayName: "Delete Memory",
  statusMessage: "Removing memory...",
  description:
    "Delete a specific saved memory ONLY when the user explicitly requests forgetting or removing it. Never fabricate deletion success if deleted is false.",
  parameters: {
    type: "object",
    properties: {
      key: {
        type: "string",
        description: "Normalized key of the memory to delete, or empty string if matching by query.",
      },
      query: {
        type: "string",
        description: "Keyword describing the specific memory to delete.",
      },
    },
    required: ["key", "query"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: z
    .object({
      key: z.string().trim().max(120),
      query: z.string().trim().max(120),
    })
    .strict()
    .refine((data) => Boolean(data.key || data.query), {
      message: "Provide a key or query identifying the memory to delete.",
    }),
  timeoutMs: 8000,
  isAvailable: isMemoryToolAvailable,
  handler: executeDeleteMemoryTool,
  formatForModel: (out) => JSON.stringify(out),
};

export const MEMORY_TOOL_DEFINITIONS = [
  saveMemoryToolDefinition,
  searchMemoriesToolDefinition,
  updateMemoryToolDefinition,
  deleteMemoryToolDefinition,
];

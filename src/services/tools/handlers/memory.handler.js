import "server-only";
import { getMemoryConfig } from "@/config/memory.config";
import {
  deleteUserMemoryByKeyOrMatch,
  listUserMemories,
  upsertUserMemory,
} from "@/services/memory/memory.service";
import { assertMemoryAccessAllowed } from "@/services/memory/memoryPolicy.service";

export async function executeSaveMemoryTool(args, context = {}) {
  const memoryConfig = context.memoryConfig || getMemoryConfig();
  assertMemoryAccessAllowed({
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    requireAuto: false,
    memoryConfig,
  });

  const result = await upsertUserMemory(
    context.userId,
    {
      category: args.category,
      key: args.key,
      value: args.value,
      description: args.description || `${args.key}: ${args.value}`,
      importance: args.importance ?? 0.85,
    },
    {
      source: "explicit",
      sourceConversationId: context.conversationId || null,
      sourceMessageId: context.userMessageId || null,
      requestId: context.requestId || null,
      config: memoryConfig,
    }
  );

  return {
    toolName: "save_memory",
    operation: result.operation,
    memory: result.memory,
  };
}

export async function executeUpdateMemoryTool(args, context = {}) {
  const memoryConfig = context.memoryConfig || getMemoryConfig();
  assertMemoryAccessAllowed({
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    requireAuto: false,
    memoryConfig,
  });

  const result = await upsertUserMemory(
    context.userId,
    {
      category: args.category || "preferences",
      key: args.key,
      value: args.value,
      description: args.description || `${args.key}: ${args.value}`,
      importance: args.importance ?? 0.9,
    },
    {
      source: "explicit",
      sourceConversationId: context.conversationId || null,
      sourceMessageId: context.userMessageId || null,
      requestId: context.requestId || null,
      config: memoryConfig,
    }
  );

  return {
    toolName: "update_memory",
    operation: result.operation,
    memory: result.memory,
  };
}

export async function executeSearchMemoriesTool(args, context = {}) {
  const memoryConfig = context.memoryConfig || getMemoryConfig();
  assertMemoryAccessAllowed({
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    requireAuto: false,
    memoryConfig,
  });

  const res = await listUserMemories(context.userId, {
    page: args.page || 1,
    limit: args.limit || 25,
    category: args.category || "all",
    status: "active",
    search: args.query || "",
  });

  return {
    toolName: "search_memories",
    memories: res.memories.map((m) => ({
      id: m.id,
      category: m.category,
      key: m.key,
      value: m.value,
      description: m.description,
      updatedAt: m.updatedAt,
    })),
    total: res.pagination.total,
    page: res.pagination.page,
    hasMore: res.pagination.hasMore,
  };
}

export async function executeDeleteMemoryTool(args, context = {}) {
  const memoryConfig = context.memoryConfig || getMemoryConfig();
  assertMemoryAccessAllowed({
    ownerType: context.ownerType || "user",
    isTemporary: Boolean(context.isTemporary),
    userPreferences: context.userPreferences || null,
    requireAuto: false,
    memoryConfig,
  });

  const deleted = await deleteUserMemoryByKeyOrMatch(
    context.userId,
    {
      key: args.key || null,
      query: args.query || "",
    },
    {
      source: "explicit",
      requestId: context.requestId || null,
      config: memoryConfig,
    }
  );

  return {
    toolName: "delete_memory",
    deleted: Boolean(deleted),
    deletedId: deleted?.deletedId || null,
    key: deleted?.key || args.key || null,
    category: deleted?.category || null,
  };
}

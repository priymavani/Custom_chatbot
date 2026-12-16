import "server-only";
import { getToolConfig } from "@/config/search.config";
import { historySearchToolDefinition } from "@/services/tools/definitions/historySearch.tool";
import { documentSearchToolDefinition } from "@/services/tools/definitions/documentSearch.tool";
import { MEMORY_TOOL_DEFINITIONS } from "@/services/tools/definitions/memory.tools";
import { webSearchToolDefinition } from "@/services/tools/definitions/webSearch.tool";
import { imageSearchToolDefinition } from "@/services/tools/definitions/imageSearch.tool";

export class ToolRegistry {
  constructor(initialTools = []) {
    this.tools = new Map();
    for (const tool of initialTools) {
      this.registerTool(tool);
    }
  }

  registerTool(definition) {
    if (!definition?.name || typeof definition.handler !== "function") {
      throw new Error("Tool definition must include a unique name and handler.");
    }
    this.tools.set(definition.name, definition);
    return this;
  }

  getTool(name) {
    return this.tools.get(name) || null;
  }

  listTools() {
    return Array.from(this.tools.values());
  }

  getAvailableTools({
    ownerType = "user",
    searchMode = "auto",
    searchConfig,
    isTemporary = false,
    userPreferences = null,
    memoryConfig = null,
    contextConfig = null,
    attachmentConfig = null,
    hasReadyDocuments = false,
  } = {}) {
    return this.listTools().filter((tool) => {
      if (typeof tool.isAvailable === "function") {
        return tool.isAvailable({
          ownerType,
          searchConfig,
          searchMode,
          isTemporary,
          userPreferences,
          memoryConfig,
          contextConfig,
          attachmentConfig,
          hasReadyDocuments,
        });
      }
      return true;
    });
  }

  toGroqResponsesTools(tools = []) {
    return tools.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: tool.strict ?? true,
    }));
  }

  resolveToolChoice({ searchMode = "auto", availableTools = [], round = 0 } = {}) {
    if (!availableTools.length) return undefined;
    // After the first tool round, allow the model to synthesize a final response
    if (round > 0) return "auto";

    if (searchMode === "web") {
      const hasWeb = availableTools.some((t) => t.name === "web_search");
      return hasWeb ? { type: "function", name: "web_search" } : "auto";
    }
    if (searchMode === "images") {
      const hasImages = availableTools.some((t) => t.name === "image_search");
      return hasImages ? { type: "function", name: "image_search" } : "auto";
    }

    return "auto";
  }

  getToolConfig() {
    return getToolConfig();
  }
}

export const defaultToolRegistry = new ToolRegistry([
  webSearchToolDefinition,
  imageSearchToolDefinition,
  ...MEMORY_TOOL_DEFINITIONS,
  historySearchToolDefinition,
  documentSearchToolDefinition,
]);

export function createDefaultToolRegistry() {
  return new ToolRegistry([
    webSearchToolDefinition,
    imageSearchToolDefinition,
    ...MEMORY_TOOL_DEFINITIONS,
    historySearchToolDefinition,
    documentSearchToolDefinition,
  ]);
}

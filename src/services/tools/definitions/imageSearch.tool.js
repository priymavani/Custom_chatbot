import "server-only";
import { z } from "zod";
import { executeImageSearchTool } from "@/services/tools/handlers/imageSearch.handler";

export const imageSearchArgsSchema = z
  .object({
    query: z
      .string({ error: "Image search query must be a string." })
      .trim()
      .min(1, "Image search query cannot be empty.")
      .max(300, "Image search query must be 300 characters or fewer."),
  })
  .strict();

export function formatImageSearchForModel(toolOutput, maxChars = 4000) {
  const images = (toolOutput.images || []).map((img) => ({
    id: img.id,
    title: img.title,
    sourceName: img.sourceName || null,
    width: img.width || null,
    height: img.height || null,
  }));

  const payload = {
    notice:
      "Image search results from Google Images are displayed automatically in the chat UI gallery. These are existing web images, NOT AI-generated images. Do not invent image URLs or render raw image markdown links.",
    query: toolOutput.query,
    count: images.length,
    images,
  };

  return JSON.stringify(payload).slice(0, maxChars);
}

export const imageSearchToolDefinition = {
  name: "image_search",
  displayName: "Google Image Search",
  statusMessage: "Finding relevant images...",
  description:
    "Find relevant photographs, diagrams, or visual references from Google Images ONLY when the user asks for images/pictures/photos or visual examples clearly improve the answer. This retrieves existing images and does NOT generate new images.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description:
          "A specific, clean Google Images search query describing the desired visual subject.",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  strict: true,
  argsSchema: imageSearchArgsSchema,
  timeoutMs: 15000,
  isAvailable({ ownerType, searchConfig, searchMode }) {
    if (searchMode === "none" || searchMode === "web") return false;
    if (!searchConfig?.imageSearchEnabled) return false;
    if (ownerType === "guest" && !searchConfig?.guestImageSearchEnabled) return false;
    return true;
  },
  handler: executeImageSearchTool,
  formatForModel: formatImageSearchForModel,
};

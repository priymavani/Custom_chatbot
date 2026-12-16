import "server-only";
import { getAiConfig } from "@/config/ai.config";
import { getMemoryConfig } from "@/config/memory.config";
import {
  MEMORY_EXTRACTION_JSON_SCHEMA,
  MEMORY_EXTRACTION_SYSTEM_PROMPT,
} from "@/prompts/memoryExtractionPrompt";
import { createGroqJsonResponse } from "@/services/ai/groq.service";
import {
  deleteUserMemoryByKeyOrMatch,
  getActiveUserMemories,
  upsertUserMemory,
} from "@/services/memory/memory.service";
import { hasProcessedExtractionRequest } from "@/services/memory/memoryEvent.service";
import {
  canAutoExtractMemory,
  containsSensitiveSecret,
  hasExplicitForgetIntent,
  looksHypothetical,
} from "@/services/memory/memoryPolicy.service";
import { extractionOutputSchema } from "@/validations/memory.validation";

const NON_MEMORY_QUESTION_ONLY_REGEX =
  /^(hi|hello|hey|thanks|thank you|ok|okay|cool|great|what is|how does|explain|write|create|generate|show me|calculate|summarize|search)\b/i;

const SELF_FACT_CUE_REGEX =
  /\b(i|i'm|i am|my|me|we|our|prefer|favorite|favourite|name is|call me|work as|working on|building|developing|studying|learning|goal|always|never|from now on|switched to|don't use|remember|forget)\b/i;

/**
 * Deterministic free-tier pre-filter: avoids calling Groq on greetings,
 * generic coding/factual questions, hypotheticals, or secret-bearing inputs.
 */
export function shouldAttemptAutoExtraction(latestUserText) {
  const text = String(latestUserText || "").trim();
  if (text.length < 6) return false;
  if (containsSensitiveSecret(text)) return false;
  if (looksHypothetical(text)) return false;

  // Reject pure generic questions that contain zero personal/self-referential cues
  if (NON_MEMORY_QUESTION_ONLY_REGEX.test(text) && !SELF_FACT_CUE_REGEX.test(text)) {
    return false;
  }

  return SELF_FACT_CUE_REGEX.test(text);
}

async function defaultRunExtraction({
  latestUserText,
  recentMessages,
  existingMemories,
  aiConfig,
  memoryConfig,
  signal,
}) {
  const recentUserSnippets = Array.isArray(recentMessages)
    ? recentMessages
        .filter((m) => m?.role === "user")
        .slice(-3)
        .map((m) => m.content)
        .join("\n- ")
    : "";

  const existingSummary =
    Array.isArray(existingMemories) && existingMemories.length > 0
      ? existingMemories
          .slice(0, 15)
          .map((m) => `- ${m.key} (${m.category}): ${m.value}`)
          .join("\n")
      : "None";

  const userPrompt = [
    `Existing active user memories:\n${existingSummary}`,
    recentUserSnippets ? `Recent prior user statements:\n- ${recentUserSnippets}` : "",
    `Latest user message to analyze:\n"""${latestUserText}"""`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await createGroqJsonResponse({
    model: aiConfig.model,
    instructions: MEMORY_EXTRACTION_SYSTEM_PROMPT,
    input: [{ role: "user", content: userPrompt }],
    jsonSchema: MEMORY_EXTRACTION_JSON_SCHEMA,
    schemaName: "memory_operations",
    maxOutputTokens: memoryConfig.extractionMaxOutputTokens,
    reasoningEffort: "low",
    timeoutMs: memoryConfig.extractionTimeoutMs,
    signal,
    config: aiConfig,
  });

  return result.parsed;
}

/**
 * Conditionally extracts, validates, and persists durable personal facts from
 * the latest user statement without interrupting or failing the main chat turn.
 */
export async function extractAndPersistMemories({
  userId,
  latestUserText,
  recentMessages = [],
  conversationId = null,
  messageId = null,
  requestId = null,
  ownerType = "user",
  isTemporary = false,
  userPreferences = null,
  alreadyMutatedKeys = new Set(),
  signal,
  aiConfig = getAiConfig(),
  memoryConfig = getMemoryConfig(),
  runExtractor = defaultRunExtraction,
} = {}) {
  const permission = canAutoExtractMemory({
    ownerType,
    isTemporary,
    userPreferences,
    memoryConfig,
  });

  if (!permission.allowed || !userId) {
    return { skipped: true, reason: permission.reason, events: [] };
  }

  if (!shouldAttemptAutoExtraction(latestUserText)) {
    return { skipped: true, reason: "NO_ELIGIBLE_CUES", events: [] };
  }

  if (requestId) {
    const alreadyDone = await hasProcessedExtractionRequest(userId, requestId).catch(
      () => false
    );
    if (alreadyDone) {
      return { skipped: true, reason: "IDEMPOTENT_REPLAY", events: [] };
    }
  }

  try {
    const existingMemories = await getActiveUserMemories(userId, {
      config: memoryConfig,
    });

    const rawOutput = await runExtractor({
      latestUserText,
      recentMessages,
      existingMemories,
      aiConfig,
      memoryConfig,
      signal,
    });

    const parsedResult = extractionOutputSchema.safeParse(rawOutput);
    if (!parsedResult.success) {
      return { skipped: false, events: [], error: "INVALID_EXTRACTION_OUTPUT" };
    }

    const allowForget = hasExplicitForgetIntent(latestUserText);
    const emittedEvents = [];

    for (const op of parsedResult.data.operations) {
      if (op.action === "delete") {
        if (!allowForget) {
          continue;
        }
        const deleted = await deleteUserMemoryByKeyOrMatch(
          userId,
          { key: op.key, query: op.value || op.key },
          { source: "automatic", requestId, config: memoryConfig }
        ).catch(() => null);

        if (deleted) {
          emittedEvents.push({
            type: "memory.deleted",
            data: {
              memoryId: deleted.deletedId,
              key: deleted.key,
              category: deleted.category,
            },
          });
        }
        continue;
      }

      if (op.action === "upsert" && op.value) {
        if (alreadyMutatedKeys.has(op.key.toLowerCase())) {
          continue;
        }
        const res = await upsertUserMemory(
          userId,
          {
            category: op.category,
            key: op.key,
            value: op.value,
            description: op.description || `${op.key}: ${op.value}`,
            importance: op.importance,
          },
          {
            source: "automatic",
            sourceConversationId: conversationId,
            sourceMessageId: messageId,
            requestId,
            config: memoryConfig,
          }
        ).catch(() => null);

        if (res?.operation === "created") {
          emittedEvents.push({
            type: "memory.saved",
            data: {
              memoryId: res.memory.id,
              category: res.memory.category,
              key: res.memory.key,
              description: res.memory.description,
            },
          });
        } else if (res?.operation === "updated") {
          emittedEvents.push({
            type: "memory.updated",
            data: {
              memoryId: res.memory.id,
              category: res.memory.category,
              key: res.memory.key,
              description: res.memory.description,
            },
          });
        }
      }
    }

    return {
      skipped: false,
      events: emittedEvents,
    };
  } catch {
    return {
      skipped: false,
      events: [],
      error: "EXTRACTION_FAILED",
    };
  }
}

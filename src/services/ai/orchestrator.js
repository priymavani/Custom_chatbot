import "server-only";
import { getAiConfig } from "@/config/ai.config";
import { getAttachmentConfig, getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { getContextConfig } from "@/config/context.config";
import { getGuestConfig } from "@/config/app.config";
import { getMemoryConfig } from "@/config/memory.config";
import { getSearchConfig, getToolConfig } from "@/config/search.config";
import { SSE_EVENTS } from "@/lib/stream";
import { validateChatRequest } from "@/lib/validation";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import Message, { toPublicMessage } from "@/models/Message";
import User from "@/models/User";
import { getSystemPrompt } from "@/prompts/systemPrompt";
import {
  attachFilesToConversation,
  getOwnedAttachmentsByIds,
} from "@/services/attachments/attachment.service";
import { processAttachmentDocument } from "@/services/documents/documentProcessing.service";
import { getEligibleReadyAttachments } from "@/services/documents/documentRetrieval.service";
import {
  consumeGroqStream,
  createGroqResponseStream,
} from "@/services/ai/groq.service";
import { defaultToolRegistry } from "@/services/ai/toolRegistry";
import { recalculateToolRoundContextBudget } from "@/services/context/contextBuilder";
import { buildAdvancedContext } from "@/services/context/contextOrchestrator";
import { buildContextProvenance } from "@/services/context/contextProvenance.service";
import { recordExecutionTrace } from "@/services/inspector/inspector.service";
import {
  canUseHistoricalRetrieval,
  indexConversationTurnChunks,
} from "@/services/retrieval/historicalRetrieval.service";
import {
  acquireConversationLock,
  createConversation,
  deriveConversationTitle,
  getOwnedConversationDoc,
  releaseConversationLock,
  userOwnerFilter,
} from "@/services/conversation/conversation.service";
import {
  acquireGuestConversationLock,
  getOrCreateGuestConversation,
  guestOwnerFilter,
  releaseGuestConversationLock,
} from "@/services/guest/guestChat.service";
import {
  buildGuestUsagePayload,
  recordGuestCompletedResponse,
  releaseGuestReservation,
  reserveGuestRequest,
} from "@/services/guest/guestSession.service";
import {
  createMessageWithSequence,
  findTurnByRequestId,
  getMessagesForContext,
  updateMessageStreamingContent,
} from "@/services/message/message.service";
import { extractAndPersistMemories } from "@/services/memory/memoryExtraction.service";
import { canUseMemory } from "@/services/memory/memoryPolicy.service";
import { retrieveRelevantMemories } from "@/services/memory/memoryRetrieval.service";
import {
  recordUsageLog,
  releaseDailyAiQuota,
  reserveDailyAiQuota,
} from "@/services/usage/usage.service";
import { executeToolCall } from "@/services/tools/toolExecutor";
import { parseToolArgumentsJson } from "@/services/tools/toolValidator";
import { extractTextFromBlocks } from "@/validations/conversation.validation";
import { AppError, ERROR_CODES, isAbortError, normalizeError } from "@/utils/errorHandler";

const CHECKPOINT_INTERVAL_MS = 2000;
const CHECKPOINT_CHAR_THRESHOLD = 600;

export function buildStructuredContent({
  text = "",
  images = [],
  sources = [],
  attachments = [],
  documentSources = [],
} = {}) {
  const blocks = [];
  if (Array.isArray(attachments) && attachments.length > 0) {
    blocks.push({ type: "attachments", attachments });
  }
  if (Array.isArray(images) && images.length > 0) {
    blocks.push({ type: "images", images });
  }
  if (typeof text === "string" && (text.length > 0 || blocks.length === 0)) {
    blocks.push({ type: "text", text });
  }
  if (Array.isArray(sources) && sources.length > 0) {
    blocks.push({ type: "sources", sources });
  }
  if (Array.isArray(documentSources) && documentSources.length > 0) {
    blocks.push({ type: "document_sources", document_sources: documentSources });
  }
  return blocks;
}

export function assertSearchModePermitted({
  ownerType = "user",
  searchMode = "auto",
  searchConfig = getSearchConfig(),
} = {}) {
  if (ownerType === "guest") {
    if (searchMode === "web" && !searchConfig.guestWebSearchEnabled) {
      throw new AppError(
        ERROR_CODES.SEARCH_NOT_ALLOWED,
        "Log in or create an account to use live web search.",
        { status: 403, retryable: false }
      );
    }
    if (searchMode === "images" && !searchConfig.guestImageSearchEnabled) {
      throw new AppError(
        ERROR_CODES.SEARCH_NOT_ALLOWED,
        "Log in or create an account to use image search.",
        { status: 403, retryable: false }
      );
    }
    return;
  }

  if (searchMode === "web" && !searchConfig.webSearchEnabled) {
    throw new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "Web search is currently unavailable because search integration is disabled or unconfigured.",
      { status: 503, retryable: false }
    );
  }

  if (searchMode === "images" && !searchConfig.imageSearchEnabled) {
    throw new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "Image search is currently unavailable because search integration is disabled or unconfigured.",
      { status: 503, retryable: false }
    );
  }
}

function mergeWebSources({ toolOutput, collectedSources, sourceUrlToId }) {
  const rawResults = Array.isArray(toolOutput?.results) ? toolOutput.results : [];
  const remappedResults = [];

  for (const item of rawResults) {
    if (!item?.url) continue;
    const key = String(item.url).toLowerCase();
    let assignedId = sourceUrlToId.get(key);
    if (!assignedId) {
      assignedId = `S${collectedSources.length + 1}`;
      sourceUrlToId.set(key, assignedId);
      collectedSources.push({
        id: assignedId,
        title: item.title,
        url: item.url,
        domain: item.domain,
        snippet: item.snippet,
        publishedAt: item.publishedAt || null,
      });
    }
    remappedResults.push({
      ...item,
      id: assignedId,
    });
  }

  return {
    ...toolOutput,
    results: remappedResults,
  };
}

function mergeImages({ images, collectedImages, seenImageUrls, maxTotal = 12 }) {
  if (!Array.isArray(images)) return;
  for (const img of images) {
    if (collectedImages.length >= maxTotal) break;
    const key = String(img?.imageUrl || img?.thumbnailUrl || "").toLowerCase();
    if (!key || seenImageUrls.has(key)) continue;
    seenImageUrls.add(key);
    collectedImages.push({
      ...img,
      id: `image_${collectedImages.length + 1}`,
    });
  }
}

function previewQueryFromArguments(rawArgs) {
  try {
    const parsed = parseToolArgumentsJson(rawArgs);
    return typeof parsed?.query === "string" ? parsed.query.slice(0, 120) : "";
  } catch {
    return "";
  }
}

function sumUsageMetadata(acc, usage) {
  if (!usage) return acc;
  const current = acc || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const inputTokens = (current.inputTokens || 0) + (usage.inputTokens || 0);
  const outputTokens = (current.outputTokens || 0) + (usage.outputTokens || 0);
  const totalTokens =
    usage.totalTokens !== undefined && usage.totalTokens !== null
      ? (current.totalTokens || 0) + usage.totalTokens
      : inputTokens + outputTokens;

  return { inputTokens, outputTokens, totalTokens };
}

async function buildReplayResponse({
  conversation,
  userMessage,
  assistantMessage,
  config,
  guestUsage = null,
}) {
  const convId = String(conversation._id || conversation.id);
  const publicConv = toPublicConversation(conversation);
  const publicUser = toPublicMessage(userMessage);
  const publicAssistant = toPublicMessage(assistantMessage);
  const cachedText = extractTextFromBlocks(assistantMessage.content);
  const cachedImages = Array.isArray(publicAssistant.content)
    ? publicAssistant.content
        .filter((b) => b.type === "images" && Array.isArray(b.images))
        .flatMap((b) => b.images)
    : [];
  const cachedSources = Array.isArray(publicAssistant.content)
    ? publicAssistant.content
        .filter((b) => b.type === "sources" && Array.isArray(b.sources))
        .flatMap((b) => b.sources)
    : [];
  const cachedDocumentSources = Array.isArray(publicAssistant.content)
    ? publicAssistant.content
        .filter((b) => b.type === "document_sources" && Array.isArray(b.document_sources))
        .flatMap((b) => b.document_sources)
    : [];

  async function* replayEvents() {
    yield {
      event: SSE_EVENTS.MESSAGE_START,
      data: {
        messageId: publicAssistant.id,
        conversationId: convId,
        userMessageId: publicUser.id,
        userSequence: publicUser.sequence,
        assistantSequence: publicAssistant.sequence,
        provider: config.providerName,
        model: config.modelDisplayName || config.model,
        modelId: config.model,
      },
    };
    if (cachedImages.length > 0) {
      yield {
        event: SSE_EVENTS.IMAGES,
        data: { images: cachedImages },
      };
    }
    if (cachedText) {
      yield {
        event: SSE_EVENTS.TEXT_DELTA,
        data: { text: cachedText },
      };
    }
    if (cachedSources.length > 0) {
      yield {
        event: SSE_EVENTS.SOURCES,
        data: { sources: cachedSources },
      };
    }
    if (cachedDocumentSources.length > 0) {
      yield {
        event: SSE_EVENTS.DOCUMENT_SOURCES,
        data: { documentSources: cachedDocumentSources },
      };
    }
    if (publicAssistant.metadata?.usage) {
      yield {
        event: SSE_EVENTS.USAGE,
        data: { usage: publicAssistant.metadata.usage },
      };
    }
    if (guestUsage) {
      yield {
        event: "guest.usage",
        data: guestUsage,
      };
    }
    yield {
      event: SSE_EVENTS.MESSAGE_COMPLETED,
      data: {
        messageId: publicAssistant.id,
        conversationId: convId,
        provider: config.providerName,
        model: config.modelDisplayName || config.model,
        modelId: config.model,
      },
    };
    if (guestUsage?.requiresAuthentication) {
      yield {
        event: "auth.required",
        data: { reason: "GUEST_LIMIT_REACHED" },
      };
    }
    yield {
      event: SSE_EVENTS.DONE,
      data: {},
    };
  }

  return {
    conversation: publicConv,
    userMessage: publicUser,
    assistantMessageId: publicAssistant.id,
    rateLimitHeaders: null,
    streamEvents: replayEvents,
  };
}

/**
 * Shared persisted streaming executor used for both authenticated and guest turns,
 * including new messages, edits, and regenerations.
 * Assumes `activeLock` for `lockRequestId` is currently held by the caller.
 */
export async function startLockedAssistantStream({
  ownerType = "user",
  userId = null,
  guestSession = null,
  guestConfig = getGuestConfig(),
  conversation,
  userMessage,
  requestId,
  lockRequestId,
  searchMode = "auto",
  isNewConversation = false,
  onPreProviderError = null,
  signal,
  config = getAiConfig(),
  searchConfig = getSearchConfig(),
  toolConfig = getToolConfig(),
  memoryConfig = getMemoryConfig(),
  contextConfig = getContextConfig(),
  attachmentConfig = getAttachmentConfig(),
  attachmentIds = [],
  userPreferences = null,
  toolRegistry = defaultToolRegistry,
  createStream = createGroqResponseStream,
  consumeStream = consumeGroqStream,
  fetchImpl,
  runMemoryExtractor,
  runSummarizer,
  embeddingProviderFn,
}) {
  const turnStartMs = Date.now();
  const isGuest = ownerType === "guest";
  const isTemporary = Boolean(conversation.isTemporary);
  const convId = String(conversation._id || conversation.id);
  const userMsgId = String(userMessage._id || userMessage.id);
  const ownerFilter = isGuest
    ? guestOwnerFilter(guestSession._id)
    : userOwnerFilter(userId);

  const releaseLock = async () => {
    if (isGuest) {
      await releaseGuestConversationLock(guestSession._id, convId, lockRequestId);
    } else {
      await releaseConversationLock(userId, convId, lockRequestId);
    }
  };

  let assistantMessage = null;
  let streamResult = null;
  let providerCalled = false;
  let dailyQuotaReservation = null;

  try {
    assertSearchModePermitted({ ownerType, searchMode, searchConfig });

    let resolvedPreferences = userPreferences;
    let limitsOverride = null;
    if (!isGuest && userId) {
      const userDoc = await User.findById(userId)
        .select("preferences limitsOverride accountStatus")
        .lean();
      if (userDoc?.accountStatus === "suspended") {
        throw new AppError(
          ERROR_CODES.ACCOUNT_SUSPENDED,
          "This account has been suspended.",
          { status: 403 }
        );
      }
      if (!resolvedPreferences) {
        resolvedPreferences = userDoc?.preferences || null;
      }
      limitsOverride = userDoc?.limitsOverride || null;
    }

    dailyQuotaReservation = await reserveDailyAiQuota({
      ownerType,
      userId: isGuest ? null : userId,
      limitsOverride,
    });

    const memoryPermission = canUseMemory({
      ownerType,
      isTemporary,
      userPreferences: resolvedPreferences,
      memoryConfig,
    });
    const historyPermission = canUseHistoricalRetrieval({
      ownerType,
      isTemporary,
      userPreferences: resolvedPreferences,
      contextConfig,
    });

    const readyDocuments =
      !isGuest && userId && attachmentConfig?.documentRagEnabled
        ? await getEligibleReadyAttachments({
            userId,
            conversationId: convId,
            attachmentIds,
          })
        : [];
    const hasReadyDocuments = readyDocuments.length > 0;

    const availableTools = toolRegistry.getAvailableTools({
      ownerType,
      searchMode,
      searchConfig,
      isTemporary,
      userPreferences: resolvedPreferences,
      memoryConfig,
      contextConfig,
      attachmentConfig,
      hasReadyDocuments,
    });
    const permittedToolNames = new Set(availableTools.map((t) => t.name));
    const groqTools = toolRegistry.toGroqResponsesTools(availableTools);

    const historyFetchLimit = Math.max(
      40,
      (contextConfig.recentMessageLimit || 20) + (contextConfig.summaryKeepRecentMessages || 12)
    );
    const contextMessages = await getMessagesForContext(ownerFilter, convId, {
      limit: historyFetchLimit,
    });
    const effectiveMaxOutputTokens = isGuest
      ? Math.min(config.maxOutputTokens, guestConfig.maxOutputTokens)
      : config.maxOutputTokens;

    const latestUserText = extractTextFromBlocks(userMessage.content);

    const memoryToolsEnabled =
      permittedToolNames.has("save_memory") ||
      permittedToolNames.has("search_memories") ||
      permittedToolNames.has("update_memory") ||
      permittedToolNames.has("delete_memory");

    const featuresConfig = getFeatureAndLimitsConfig();
    const canApplyCustom =
      !isGuest &&
      featuresConfig.customInstructionsEnabled &&
      (!isTemporary || resolvedPreferences?.applyCustomInstructionsInTemp === true);
    const styleLine =
      canApplyCustom &&
      resolvedPreferences?.responseStyle &&
      resolvedPreferences.responseStyle !== "balanced"
        ? `Preferred response style: ${resolvedPreferences.responseStyle}.`
        : "";
    const customInstructions = canApplyCustom
      ? [styleLine, resolvedPreferences?.customInstructions || ""]
          .filter(Boolean)
          .join("\n")
          .slice(0, 1600)
      : "";

    const systemPrompt = getSystemPrompt({
      webSearchEnabled: permittedToolNames.has("web_search"),
      imageSearchEnabled: permittedToolNames.has("image_search"),
      searchMode,
      memoryEnabled: memoryPermission.allowed,
      memoryToolsEnabled,
      historyRetrievalEnabled: historyPermission.allowed,
      documentRagEnabled: hasReadyDocuments,
      customInstructions,
      isTemporary,
    });

    const context = await buildAdvancedContext({
      userId: isGuest ? null : userId,
      ownerType,
      isTemporary,
      userPreferences: resolvedPreferences,
      conversation,
      messages: contextMessages,
      latestUserText,
      tools: groqTools,
      systemPrompt,
      requestId,
      signal,
      attachmentIds,
      aiConfig: {
        ...config,
        maxOutputTokens: effectiveMaxOutputTokens,
      },
      memoryConfig,
      contextConfig,
      attachmentConfig,
      runSummarizer,
      embeddingProviderFn,
    });
    const memoryRetrieval = context.memoryRetrieval;

    assistantMessage = await createMessageWithSequence({
      ownerType,
      userId: isGuest ? null : userId,
      guestSessionId: isGuest ? guestSession._id : null,
      guestExpiresAt: isGuest ? guestSession.expiresAt : null,
      conversationId: convId,
      role: "assistant",
      content: [{ type: "text", text: "" }],
      status: "streaming",
      requestId,
      replyToMessageId: userMsgId,
      metadata: {
        provider: config.providerName,
        model: config.model,
      },
    });

    providerCalled = true;
    const round0Params = {
      model: config.model,
      instructions: context.instructions,
      input: context.input,
      maxOutputTokens: effectiveMaxOutputTokens,
      reasoningEffort: config.reasoningEffort,
      maxPreStreamRetries: config.requestLimits.maxPreStreamRetries,
      maxRetryAfterSeconds: config.requestLimits.maxRetryAfterSeconds,
      signal,
    };
    if (groqTools.length > 0) {
      round0Params.tools = groqTools;
      round0Params.toolChoice = toolRegistry.resolveToolChoice({
        searchMode,
        availableTools,
        round: 0,
      });
    }

    streamResult = await createStream(round0Params);

    const assistantMsgId = String(assistantMessage._id);
    const rateLimitHeaders = streamResult?.rateLimitHeaders || null;

    async function* streamEvents() {
      let accumulatedText = "";
      let lastCheckpointText = "";
      let lastCheckpointAt = Date.now();
      let latestUsage = null;
      let finishReason = "stop";

      const collectedSources = [];
      const sourceUrlToId = new Map();
      const collectedDocumentSources = [
        ...(context.documentRetrieval?.documentSources || []),
      ];
      const collectedImages = [];
      const seenImageUrls = new Set();
      const toolsUsed = new Set();
      const searchQueries = new Set();
      const seenCallSignatures = new Set();
      const alreadyMutatedMemoryKeys = new Set();
      const toolTraceRecords = [];
      const retrievedHistoryChunks = [...(context.historicalChunks || [])];
      let totalToolCallsExecuted = 0;
      let firstTokenAtMs = null;
      let toolTokensTotal = context.stats?.toolTokens || 0;
      let searchCacheHits = 0;
      const generationStartMs = Date.now();

      const currentInput = Array.isArray(context.input) ? [...context.input] : [];
      const deadlineAt = Date.now() + (toolConfig.overallDeadlineMs || 60000);
      let activeEnvelope = streamResult;

      try {
        if (isNewConversation) {
          yield {
            event: SSE_EVENTS.CONVERSATION_CREATED,
            data: {
              conversation: toPublicConversation(conversation),
            },
          };
        }

        yield {
          event: SSE_EVENTS.MESSAGE_START,
          data: {
            messageId: assistantMsgId,
            conversationId: convId,
            userMessageId: userMsgId,
            userSequence: userMessage.sequence,
            assistantSequence: assistantMessage.sequence,
            provider: config.providerName,
            model: config.modelDisplayName || config.model,
            modelId: config.model,
          },
        };

        yield {
          event: SSE_EVENTS.CONTEXT_PREPARED,
          data: {
            estimatedInputTokens: context.stats?.estimatedInputTokens || 0,
            memoryCount: memoryRetrieval.usedCount || 0,
            historicalChunkCount: retrievedHistoryChunks.length,
            summaryUsed: Boolean(context.stats?.summaryTokens > 0),
            retrievalMode: context.retrievalMode || "hybrid",
          },
        };

        if (context.summaryResult?.updated && context.summaryResult?.summaryDoc) {
          yield {
            event: SSE_EVENTS.CONTEXT_SUMMARY_UPDATED,
            data: {
              version: context.summaryResult.summaryDoc.version,
              coveredThroughSequence:
                context.summaryResult.summaryDoc.coveredThroughSequence,
            },
          };
        }

        if (retrievedHistoryChunks.length > 0) {
          yield {
            event: SSE_EVENTS.CONTEXT_RETRIEVED,
            data: {
              provenance: context.provenance,
            },
          };
        }

        if (memoryRetrieval.usedCount > 0) {
          yield {
            event: SSE_EVENTS.MEMORY_USED,
            data: { count: memoryRetrieval.usedCount },
          };
        }

        if (collectedDocumentSources.length > 0) {
          yield {
            event: SSE_EVENTS.DOCUMENT_RETRIEVED,
            data: {
              count: collectedDocumentSources.length,
              documentSources: collectedDocumentSources,
            },
          };
          yield {
            event: SSE_EVENTS.DOCUMENT_SOURCES,
            data: { documentSources: collectedDocumentSources },
          };
        }

        for (let round = 0; round <= (toolConfig.maxToolRounds || 2); round += 1) {
          let roundText = "";
          const roundToolCalls = [];

          for await (const item of consumeStream(activeEnvelope, { signal })) {
            if (signal?.aborted) {
              break;
            }

            if (item.type === "text.delta") {
              if (firstTokenAtMs === null && item.text) {
                firstTokenAtMs = Date.now();
              }
              roundText += item.text;
              accumulatedText += item.text;
              yield {
                event: SSE_EVENTS.TEXT_DELTA,
                data: { text: item.text },
              };

              const now = Date.now();
              if (
                now - lastCheckpointAt >= CHECKPOINT_INTERVAL_MS ||
                accumulatedText.length - lastCheckpointText.length >=
                  CHECKPOINT_CHAR_THRESHOLD
              ) {
                lastCheckpointAt = now;
                lastCheckpointText = accumulatedText;
                await updateMessageStreamingContent(assistantMsgId, {
                  content: buildStructuredContent({
                    text: accumulatedText,
                    images: collectedImages,
                    sources: collectedSources,
                  }),
                  status: "streaming",
                }).catch(() => {});
              }
            } else if (item.type === "tool_call" && item.toolCall) {
              roundToolCalls.push(item.toolCall);
            } else if (item.type === "usage") {
              latestUsage = sumUsageMetadata(latestUsage, item.usage);
            } else if (item.type === "incomplete") {
              finishReason = item.reason || "max_output_tokens";
              const notice = "\n\n*[Response reached output limit and was truncated.]*";
              accumulatedText += notice;
              yield {
                event: SSE_EVENTS.TEXT_DELTA,
                data: { text: notice },
              };
            }
          }

          if (signal?.aborted) {
            break;
          }

          if (roundToolCalls.length === 0 || groqTools.length === 0) {
            break;
          }

          const reachedRoundCap = round >= (toolConfig.maxToolRounds || 2);
          const reachedDeadline = Date.now() >= deadlineAt;
          if (reachedRoundCap || reachedDeadline) {
            break;
          }

          for (const tc of roundToolCalls) {
            currentInput.push({
              type: "function_call",
              call_id: tc.call_id || tc.id,
              name: tc.name,
              arguments: tc.arguments || "{}",
            });
          }

          for (const tc of roundToolCalls) {
            if (signal?.aborted) break;
            const callId = tc.call_id || tc.id;

            if (totalToolCallsExecuted >= (toolConfig.maxToolCalls || 3)) {
              currentInput.push({
                type: "function_call_output",
                call_id: callId,
                output: JSON.stringify({
                  skipped: true,
                  reason: "Maximum tool calls per turn reached.",
                }),
              });
              continue;
            }

            const toolDef = toolRegistry.getTool(tc.name);
            const previewQuery = previewQueryFromArguments(tc.arguments);

            yield {
              event: SSE_EVENTS.TOOL_START,
              data: {
                tool: tc.name,
                callId,
                label: toolDef?.statusMessage || `Running ${tc.name}...`,
                query: previewQuery,
              },
            };

            totalToolCallsExecuted += 1;
            const toolCallStartedAt = Date.now();

            const execution = await executeToolCall({
              call: tc,
              registry: toolRegistry,
              permittedToolNames,
              context: {
                userId: isGuest ? null : userId,
                ownerType,
                isTemporary,
                userPreferences: resolvedPreferences,
                conversationId: convId,
                attachmentIds,
                userMessageId: userMsgId,
                requestId,
                signal,
                searchConfig,
                memoryConfig,
                contextConfig,
                embeddingProviderFn,
                fetchImpl,
              },
              toolConfig,
              seenCallSignatures,
            });

            const toolDurationMs = Date.now() - toolCallStartedAt;

            if (execution.ok) {
              const cacheHit = Boolean(execution.result?.fromCache);
              if (cacheHit) searchCacheHits += 1;
              toolTraceRecords.push({
                name: execution.toolName,
                durationMs: toolDurationMs,
                status: "completed",
                cacheHit,
              });
              toolsUsed.add(execution.toolName);
              if (
                (execution.toolName === "web_search" ||
                  execution.toolName === "image_search") &&
                execution.args?.query
              ) {
                searchQueries.add(execution.args.query);
              }

              let modelOutputStr = execution.outputForModel;

              if (execution.toolName === "web_search" && execution.result) {
                const remapped = mergeWebSources({
                  toolOutput: execution.result,
                  collectedSources,
                  sourceUrlToId,
                });
                const def = toolRegistry.getTool("web_search");
                if (typeof def?.formatForModel === "function") {
                  modelOutputStr = def.formatForModel(
                    remapped,
                    toolConfig.maxToolResultChars
                  );
                }

                if (collectedSources.length > 0) {
                  yield {
                    event: SSE_EVENTS.SOURCES,
                    data: { sources: [...collectedSources] },
                  };
                }
              } else if (execution.toolName === "image_search" && execution.result) {
                mergeImages({
                  images: execution.result.images,
                  collectedImages,
                  seenImageUrls,
                  maxTotal: Math.max(6, (searchConfig.maxImageResults || 6) * 2),
                });

                if (collectedImages.length > 0) {
                  yield {
                    event: SSE_EVENTS.IMAGES,
                    data: { images: [...collectedImages] },
                  };
                }
              } else if (
                (execution.toolName === "save_memory" ||
                  execution.toolName === "update_memory") &&
                execution.result?.memory
              ) {
                const mem = execution.result.memory;
                if (mem.key) {
                  alreadyMutatedMemoryKeys.add(mem.key.toLowerCase());
                }
                if (execution.result.operation === "created") {
                  yield {
                    event: SSE_EVENTS.MEMORY_SAVED,
                    data: {
                      memoryId: mem.id,
                      category: mem.category,
                      key: mem.key,
                      description: mem.description,
                    },
                  };
                } else if (execution.result.operation === "updated") {
                  yield {
                    event: SSE_EVENTS.MEMORY_UPDATED,
                    data: {
                      memoryId: mem.id,
                      category: mem.category,
                      key: mem.key,
                      description: mem.description,
                    },
                  };
                }
              } else if (
                execution.toolName === "search_conversation_history" &&
                Array.isArray(execution.result?.chunks)
              ) {
                for (const c of execution.result.chunks) {
                  if (!retrievedHistoryChunks.some((ex) => ex.conversationId === c.conversationId && ex.startSequence === c.startSequence)) {
                    retrievedHistoryChunks.push(c);
                  }
                }
                if (retrievedHistoryChunks.length > 0) {
                  yield {
                    event: SSE_EVENTS.CONTEXT_RETRIEVED,
                    data: {
                      provenance: buildContextProvenance({
                        memoryCount: memoryRetrieval.usedCount,
                        recentMessageCount: context.stats?.includedMessagesCount || 0,
                        summaryUsed: Boolean(context.stats?.summaryTokens > 0),
                        historicalChunks: retrievedHistoryChunks,
                        toolsUsed: Array.from(toolsUsed),
                      }),
                    },
                  };
                }
              } else if (
                execution.toolName === "search_documents" &&
                Array.isArray(execution.result?.documentSources)
              ) {
                for (const docSrc of execution.result.documentSources) {
                  if (!collectedDocumentSources.some((d) => d.attachmentId === docSrc.attachmentId && d.pageStart === docSrc.pageStart && d.lineStart === docSrc.lineStart)) {
                    const nextId = `D${collectedDocumentSources.length + 1}`;
                    collectedDocumentSources.push({ ...docSrc, id: nextId });
                  }
                }
                if (collectedDocumentSources.length > 0) {
                  yield {
                    event: SSE_EVENTS.DOCUMENT_SOURCES,
                    data: { documentSources: [...collectedDocumentSources] },
                  };
                }
              } else if (
                execution.toolName === "delete_memory" &&
                execution.result?.deleted
              ) {
                if (execution.result.key) {
                  alreadyMutatedMemoryKeys.add(execution.result.key.toLowerCase());
                }
                yield {
                  event: SSE_EVENTS.MEMORY_DELETED,
                  data: {
                    memoryId: execution.result.deletedId,
                    key: execution.result.key,
                    category: execution.result.category,
                  },
                };
              }

              currentInput.push({
                type: "function_call_output",
                call_id: callId,
                output: modelOutputStr,
              });

              yield {
                event: SSE_EVENTS.TOOL_COMPLETED,
                data: {
                  tool: execution.toolName,
                  callId,
                  query: execution.args?.query || "",
                  fromCache: Boolean(execution.result?.fromCache),
                  resultCount:
                    execution.toolName === "image_search"
                      ? execution.result?.images?.length || 0
                      : execution.result?.results?.length || 0,
                },
              };
            } else {
              toolTraceRecords.push({
                name: execution.toolName || tc.name,
                durationMs: toolDurationMs,
                status: execution.skipped ? "skipped" : "error",
                cacheHit: false,
              });
              currentInput.push({
                type: "function_call_output",
                call_id: callId,
                output: execution.outputForModel,
              });

              yield {
                event: SSE_EVENTS.TOOL_ERROR,
                data: {
                  tool: execution.toolName || tc.name,
                  callId,
                  code: execution.error?.code || ERROR_CODES.TOOL_EXECUTION_FAILED,
                  message:
                    execution.error?.message || "Search tool execution failed.",
                },
              };
            }
          }

          if (roundText.trim() && accumulatedText) {
            accumulatedText += "\n\n";
            yield {
              event: SSE_EVENTS.TEXT_DELTA,
              data: { text: "\n\n" },
            };
          }

          const nextRound = round + 1;
          const allowMoreTools = nextRound < (toolConfig.maxToolRounds || 2);
          const recalcBudget = recalculateToolRoundContextBudget({
            instructions: context.instructions,
            inputItems: currentInput,
            tools: groqTools,
            totalBudget: config.contextTokenBudget,
            reservedOutputTokens: effectiveMaxOutputTokens,
            contextConfig,
          });
          toolTokensTotal = recalcBudget.toolItemsTokens;
          if (recalcBudget.inputItems !== currentInput) {
            currentInput.splice(0, currentInput.length, ...recalcBudget.inputItems);
          }

          activeEnvelope = await createStream({
            model: config.model,
            instructions: context.instructions,
            input: currentInput,
            maxOutputTokens: effectiveMaxOutputTokens,
            reasoningEffort: config.reasoningEffort,
            tools: groqTools,
            toolChoice: allowMoreTools
              ? toolRegistry.resolveToolChoice({
                  searchMode,
                  availableTools,
                  round: nextRound,
                })
              : "none",
            maxPreStreamRetries: config.requestLimits.maxPreStreamRetries,
            maxRetryAfterSeconds: config.requestLimits.maxRetryAfterSeconds,
            signal,
          });
        }

        const finalContentBlocks = buildStructuredContent({
          text: accumulatedText,
          images: collectedImages,
          sources: collectedSources,
          documentSources: collectedDocumentSources,
        });

        if (signal?.aborted) {
          await updateMessageStreamingContent(assistantMsgId, {
            content: finalContentBlocks,
            status: "stopped",
            metadata: {
              provider: config.providerName,
              model: config.model,
              inputTokens: latestUsage?.inputTokens ?? null,
              outputTokens: latestUsage?.outputTokens ?? null,
              totalTokens: latestUsage?.totalTokens ?? null,
              finishReason: "stopped",
              toolsUsed: Array.from(toolsUsed),
              searchQueries: Array.from(searchQueries),
            },
          }).catch(() => {});
          return;
        }

        // Persist completed response BEFORE reporting completion to client
        await updateMessageStreamingContent(assistantMsgId, {
          content: finalContentBlocks,
          status: "completed",
          metadata: {
            provider: config.providerName,
            model: config.model,
            inputTokens: latestUsage?.inputTokens ?? null,
            outputTokens: latestUsage?.outputTokens ?? null,
            totalTokens: latestUsage?.totalTokens ?? null,
            finishReason,
            toolsUsed: Array.from(toolsUsed),
            searchQueries: Array.from(searchQueries),
          },
        });

        await Conversation.updateOne(
          { _id: convId, ...ownerFilter },
          { $set: { lastMessageAt: new Date() } }
        ).catch(() => {});

        if (!isGuest && !isTemporary && userId && historyPermission.allowed) {
          await indexConversationTurnChunks({
            userId,
            conversation,
            ownerType,
            userPreferences: resolvedPreferences,
            maxChunksPerPass: 2,
            signal,
            contextConfig,
            providerFn: embeddingProviderFn,
          }).catch(() => {});
        }

        if (latestUsage) {
          yield {
            event: SSE_EVENTS.USAGE,
            data: {
              usage: latestUsage,
              contextStats: context.stats,
            },
          };
        }

        let guestUsage = null;
        if (isGuest) {
          const updatedGuest = await recordGuestCompletedResponse(
            guestSession._id,
            guestConfig
          );
          guestUsage = buildGuestUsagePayload(updatedGuest || guestSession, guestConfig);
          yield {
            event: SSE_EVENTS.GUEST_USAGE,
            data: guestUsage,
          };
        } else if (!isTemporary && userId && memoryPermission.allowed) {
          const extraction = await extractAndPersistMemories({
            userId,
            latestUserText,
            recentMessages: contextMessages.slice(0, -1),
            conversationId: convId,
            messageId: userMsgId,
            requestId,
            ownerType,
            isTemporary,
            userPreferences: resolvedPreferences,
            alreadyMutatedKeys: alreadyMutatedMemoryKeys,
            signal,
            aiConfig: config,
            memoryConfig,
            ...(runMemoryExtractor ? { runExtractor: runMemoryExtractor } : {}),
          });

          if (Array.isArray(extraction?.events)) {
            for (const memEv of extraction.events) {
              yield {
                event: memEv.type,
                data: memEv.data,
              };
            }
          }
        }

        const finalProvenance = buildContextProvenance({
          memoryCount: memoryRetrieval.usedCount || 0,
          recentMessageCount: context.stats?.includedMessagesCount || 0,
          summaryUsed: Boolean(context.stats?.summaryTokens > 0),
          historicalChunks: retrievedHistoryChunks,
          toolsUsed: Array.from(toolsUsed),
        });

        if (!isGuest && !isTemporary && userId && contextConfig.inspectorEnabled) {
          const summaryAuxTokens = context.summaryResult?.auxiliaryUsage?.totalTokens || 0;
          const recordedTrace = await recordExecutionTrace(
            {
              userId,
              ownerType,
              isTemporary,
              conversationId: convId,
              messageId: assistantMsgId,
              requestId,
              status: "completed",
              timings: {
                totalMs: Date.now() - turnStartMs,
                contextBuildMs: context.timings?.contextBuildMs ?? null,
                memoryRetrievalMs: context.timings?.memoryRetrievalMs ?? null,
                historicalRetrievalMs: context.timings?.historicalRetrievalMs ?? null,
                generationMs: Date.now() - generationStartMs,
                firstTokenMs:
                  firstTokenAtMs !== null ? firstTokenAtMs - generationStartMs : null,
              },
              tokens: {
                estimatedInputTokens: context.stats?.estimatedInputTokens ?? null,
                actualInputTokens: latestUsage?.inputTokens ?? null,
                actualOutputTokens: latestUsage?.outputTokens ?? null,
                actualTotalTokens: latestUsage?.totalTokens ?? null,
                auxiliaryTokens: summaryAuxTokens,
              },
              contextBreakdown: {
                systemTokens: context.stats?.systemTokens ?? 0,
                memoryTokens: context.stats?.memoryTokens ?? 0,
                summaryTokens: context.stats?.summaryTokens ?? 0,
                recentHistoryTokens: context.stats?.recentHistoryTokens ?? 0,
                retrievedHistoryTokens: context.stats?.historicalTokens ?? 0,
                toolTokens: toolTokensTotal,
              },
              retrieval: {
                memoryCount: memoryRetrieval.usedCount || 0,
                historicalChunkCount: retrievedHistoryChunks.length,
                summaryUsed: Boolean(context.stats?.summaryTokens > 0),
                mode: context.retrievalMode || "hybrid",
                cacheHits: searchCacheHits,
              },
              tools: toolTraceRecords,
              provenance: finalProvenance,
            },
            { contextConfig }
          );

          if (recordedTrace) {
            yield {
              event: SSE_EVENTS.INSPECTOR_COMPLETED,
              data: { trace: recordedTrace },
            };
          }
        }

        const totalDurationMs = Date.now() - turnStartMs;
        await recordUsageLog({
          userId: isGuest ? null : userId,
          guestSessionId: isGuest ? guestSession?._id : null,
          requestId,
          operation: "chat_generation",
          provider: config.providerName,
          model: config.model,
          inputTokens: latestUsage?.inputTokens ?? 0,
          outputTokens: latestUsage?.outputTokens ?? 0,
          totalTokens: latestUsage?.totalTokens ?? 0,
          searchRequests: searchQueries.size,
          cacheHits: searchCacheHits,
          durationMs: totalDurationMs,
          status: "completed",
        });

        if (context.summaryResult?.auxiliaryUsage?.totalTokens) {
          await recordUsageLog({
            userId: isGuest ? null : userId,
            requestId,
            operation: "conversation_summary",
            provider: config.providerName,
            model: config.model,
            inputTokens: context.summaryResult.auxiliaryUsage.inputTokens || 0,
            outputTokens: context.summaryResult.auxiliaryUsage.outputTokens || 0,
            totalTokens: context.summaryResult.auxiliaryUsage.totalTokens || 0,
            status: "completed",
          });
        }

        yield {
          event: SSE_EVENTS.MESSAGE_COMPLETED,
          data: {
            messageId: assistantMsgId,
            conversationId: convId,
            provider: config.providerName,
            model: config.modelDisplayName || config.model,
            modelId: config.model,
            finishReason,
          },
        };

        if (isGuest && guestUsage?.requiresAuthentication) {
          yield {
            event: SSE_EVENTS.AUTH_REQUIRED,
            data: { reason: "GUEST_LIMIT_REACHED" },
          };
        }

        yield {
          event: SSE_EVENTS.DONE,
          data: {},
        };
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          await updateMessageStreamingContent(assistantMsgId, {
            content: buildStructuredContent({
              text: accumulatedText,
              images: collectedImages,
              sources: collectedSources,
            }),
            status: "stopped",
            metadata: {
              provider: config.providerName,
              model: config.model,
              finishReason: "stopped",
              toolsUsed: Array.from(toolsUsed),
              searchQueries: Array.from(searchQueries),
            },
          }).catch(() => {});

          if (!isGuest && !isTemporary && userId && contextConfig.inspectorEnabled) {
            await recordExecutionTrace(
              {
                userId,
                ownerType,
                isTemporary,
                conversationId: convId,
                messageId: assistantMsgId,
                requestId,
                status: "stopped",
                timings: {
                  totalMs: Date.now() - turnStartMs,
                  contextBuildMs: context.timings?.contextBuildMs ?? null,
                  generationMs: Date.now() - generationStartMs,
                },
                tools: toolTraceRecords,
              },
              { contextConfig }
            );
          }
          return;
        }

        await updateMessageStreamingContent(assistantMsgId, {
          content: buildStructuredContent({
            text: accumulatedText,
            images: collectedImages,
            sources: collectedSources,
          }),
          status: "failed",
          metadata: {
            provider: config.providerName,
            model: config.model,
            finishReason: "error",
            toolsUsed: Array.from(toolsUsed),
            searchQueries: Array.from(searchQueries),
          },
        }).catch(() => {});

        const normalized = normalizeError(error);

        if (!isGuest && !isTemporary && userId && contextConfig.inspectorEnabled) {
          await recordExecutionTrace(
            {
              userId,
              ownerType,
              isTemporary,
              conversationId: convId,
              messageId: assistantMsgId,
              requestId,
              status: "failed",
              timings: {
                totalMs: Date.now() - turnStartMs,
                contextBuildMs: context.timings?.contextBuildMs ?? null,
                generationMs: Date.now() - generationStartMs,
              },
              tools: toolTraceRecords,
              errorCode: normalized.code,
            },
            { contextConfig }
          );
        }
        yield {
          event: SSE_EVENTS.ERROR,
          data: {
            code: normalized.code,
            message: normalized.message,
            retryable: normalized.retryable,
          },
        };

        if (isGuest) {
          const usage = buildGuestUsagePayload(guestSession, guestConfig);
          yield {
            event: SSE_EVENTS.GUEST_USAGE,
            data: usage,
          };
          if (usage.requiresAuthentication) {
            yield {
              event: SSE_EVENTS.AUTH_REQUIRED,
              data: { reason: "GUEST_LIMIT_REACHED" },
            };
          }
        }

        yield {
          event: SSE_EVENTS.DONE,
          data: {},
        };
      } finally {
        await releaseLock();
      }
    }

    return {
      conversation: toPublicConversation(conversation),
      userMessage: toPublicMessage(userMessage),
      assistantMessageId: assistantMsgId,
      rateLimitHeaders,
      streamEvents,
    };
  } catch (error) {
    if (!providerCalled) {
      if (dailyQuotaReservation) {
        await releaseDailyAiQuota({
          ownerType,
          userId: isGuest ? null : userId,
          dayKey: dailyQuotaReservation.dayKey,
        }).catch(() => {});
      }
      if (typeof onPreProviderError === "function") {
        await onPreProviderError().catch(() => {});
      }
    }
    if (assistantMessage?._id) {
      await updateMessageStreamingContent(assistantMessage._id, {
        status: signal?.aborted || isAbortError(error) ? "stopped" : "failed",
      }).catch(() => {});
    }
    await releaseLock();
    throw error;
  }
}

/**
 * Handles authenticated POST /api/chat execution.
 */
export async function startAuthenticatedChatTurn(
  { userId, payload },
  {
    signal,
    config = getAiConfig(),
    searchConfig = getSearchConfig(),
    toolConfig = getToolConfig(),
    memoryConfig = getMemoryConfig(),
    contextConfig = getContextConfig(),
    toolRegistry = defaultToolRegistry,
    createStream = createGroqResponseStream,
    consumeStream = consumeGroqStream,
    fetchImpl,
    runMemoryExtractor,
    runSummarizer,
    embeddingProviderFn,
  } = {}
) {
  if (!config.apiKey) {
    throw new AppError(
      ERROR_CODES.MISSING_API_KEY,
      "Groq API key is not configured on the server. Please set GROQ_API_KEY.",
      { status: 503, retryable: false }
    );
  }

  const validated = validateChatRequest(payload, {
    maxMessageLength: config.requestLimits.maxMessageLength,
  });

  const { conversationId, message, requestId, searchMode, isTemporary, attachmentIds = [] } = validated;
  assertSearchModePermitted({ ownerType: "user", searchMode, searchConfig });
  const attachmentConfig = getAttachmentConfig();

  if (attachmentIds.length > attachmentConfig.maxCountPerMessage) {
    throw new AppError(
      ERROR_CODES.ATTACHMENT_LIMIT_EXCEEDED,
      `Maximum of ${attachmentConfig.maxCountPerMessage} attachments allowed per message.`,
      { status: 400, retryable: false }
    );
  }

  let verifiedAttachments = [];
  if (attachmentIds.length > 0) {
    const ownedDocs = await getOwnedAttachmentsByIds(userId, attachmentIds);
    for (const doc of ownedDocs) {
      if (doc.status === "failed") {
        throw new AppError(
          ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
          `Attachment "${doc.originalName}" failed processing and cannot be queried.`,
          { status: 422, retryable: false }
        );
      }
      if (doc.status === "uploaded" || doc.status === "processing") {
        await processAttachmentDocument(userId, String(doc._id), {
          signal,
          attachmentConfig,
          contextConfig,
          embeddingProviderFn,
        });
      }
    }
    verifiedAttachments = await getOwnedAttachmentsByIds(userId, attachmentIds);
  }

  if (!conversationId && isTemporary && !memoryConfig.temporaryChatEnabled) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "Temporary Chat is currently disabled on the server.",
      { status: 403, retryable: false }
    );
  }

  let conversation;
  let isNewConversation = false;

  if (!conversationId) {
    conversation = await createConversation(userId, {
      title: deriveConversationTitle(message.text),
      isTemporary,
      temporaryTtlHours: memoryConfig.temporaryChatTtlHours,
    });
    isNewConversation = true;
  } else {
    conversation = await getOwnedConversationDoc(userId, conversationId);
  }

  const convId = String(conversation._id || conversation.id);
  const lockRequestId = `chat_${requestId}`;
  const ownerFilter = userOwnerFilter(userId);

  await acquireConversationLock(userId, convId, lockRequestId);

  try {
    if (!isNewConversation) {
      const existingTurn = await findTurnByRequestId(ownerFilter, convId, requestId);
      if (existingTurn?.userMessage) {
        if (existingTurn.assistantMessage?.status === "completed") {
          await releaseConversationLock(userId, convId, lockRequestId);
          return buildReplayResponse({
            conversation,
            userMessage: existingTurn.userMessage,
            assistantMessage: existingTurn.assistantMessage,
            config,
          });
        }

        if (existingTurn.assistantMessage) {
          await Message.deleteOne({ _id: existingTurn.assistantMessage._id });
          await Conversation.updateOne(
            { _id: convId, ...ownerFilter, messageCount: { $gt: 0 } },
            { $inc: { messageCount: -1 } }
          );
        }

        return await startLockedAssistantStream({
          ownerType: "user",
          userId,
          conversation: await getOwnedConversationDoc(userId, convId),
          userMessage: existingTurn.userMessage,
          requestId,
          lockRequestId,
          searchMode,
          isNewConversation: false,
          signal,
          config,
          searchConfig,
          toolConfig,
          memoryConfig,
          contextConfig,
          toolRegistry,
          createStream,
          consumeStream,
          fetchImpl,
          runMemoryExtractor,
          runSummarizer,
          embeddingProviderFn,
        });
      }
    }

    if (verifiedAttachments.length > 0) {
      await attachFilesToConversation(userId, attachmentIds, convId);
    }

    const userContentBlocks = buildStructuredContent({
      text: message.text,
      attachments: verifiedAttachments.map((att) => ({
        id: String(att._id),
        originalName: att.originalName,
        mimeType: att.mimeType,
        extension: att.extension,
        sizeBytes: att.sizeBytes,
        pageCount: att.pageCount ?? null,
        chunkCount: att.chunkCount ?? 0,
        isTruncated: Boolean(att.isTruncated),
      })),
    });

    const userMessage = await createMessageWithSequence({
      ownerType: "user",
      userId,
      conversationId: convId,
      role: "user",
      content: userContentBlocks,
      status: "completed",
      requestId,
    });

    if (userMessage.sequence === 1 && conversation.title === "New Chat") {
      const nextTitle = deriveConversationTitle(message.text);
      await Conversation.updateOne(
        { _id: convId, ...ownerFilter },
        { $set: { title: nextTitle } }
      );
      conversation.title = nextTitle;
    }

    return await startLockedAssistantStream({
      ownerType: "user",
      userId,
      conversation,
      userMessage,
      requestId,
      lockRequestId,
      searchMode,
      attachmentIds,
      attachmentConfig,
      isNewConversation,
      signal,
      config,
      searchConfig,
      toolConfig,
      memoryConfig,
      contextConfig,
      toolRegistry,
      createStream,
      consumeStream,
      fetchImpl,
      runMemoryExtractor,
      runSummarizer,
      embeddingProviderFn,
    });
  } catch (error) {
    await releaseConversationLock(userId, convId, lockRequestId);
    throw error;
  }
}

/**
 * Handles anonymous guest POST /api/chat execution with atomic quota reservation,
 * single-conversation ownership, requestId idempotency, and post-response auth trigger.
 */
export async function startGuestChatTurn(
  { guestSession, payload },
  {
    signal,
    config = getAiConfig(),
    guestConfig = getGuestConfig(),
    searchConfig = getSearchConfig(),
    toolConfig = getToolConfig(),
    toolRegistry = defaultToolRegistry,
    createStream = createGroqResponseStream,
    consumeStream = consumeGroqStream,
    fetchImpl,
  } = {}
) {
  if (!config.apiKey) {
    throw new AppError(
      ERROR_CODES.MISSING_API_KEY,
      "Groq API key is not configured on the server. Please set GROQ_API_KEY.",
      { status: 503, retryable: false }
    );
  }

  const validated = validateChatRequest(payload, {
    maxMessageLength: guestConfig.maxMessageLength,
  });

  const { conversationId, message, requestId, searchMode } = validated;
  assertSearchModePermitted({ ownerType: "guest", searchMode, searchConfig });
  const hadConversationBefore = Boolean(guestSession.conversationId);

  const conversation = await getOrCreateGuestConversation(guestSession, {
    requestedConversationId: conversationId,
    title: deriveConversationTitle(message.text),
  });
  const isNewConversation = !hadConversationBefore;
  const convId = String(conversation._id || conversation.id);
  const lockRequestId = `gchat_${requestId}`;
  const ownerFilter = guestOwnerFilter(guestSession._id);

  await acquireGuestConversationLock(guestSession._id, convId, lockRequestId);

  let reservedSession = null;

  try {
    // Check requestId idempotency BEFORE consuming a guest quota slot
    const existingTurn = await findTurnByRequestId(ownerFilter, convId, requestId);
    if (existingTurn?.userMessage && existingTurn.assistantMessage?.status === "completed") {
      await releaseGuestConversationLock(guestSession._id, convId, lockRequestId);
      const guestUsage = buildGuestUsagePayload(guestSession, guestConfig);
      return buildReplayResponse({
        conversation,
        userMessage: existingTurn.userMessage,
        assistantMessage: existingTurn.assistantMessage,
        config,
        guestUsage,
      });
    }

    reservedSession = await reserveGuestRequest(guestSession._id, guestConfig);

    let userMessage;
    if (existingTurn?.userMessage) {
      if (existingTurn.assistantMessage) {
        await Message.deleteOne({ _id: existingTurn.assistantMessage._id });
        await Conversation.updateOne(
          { _id: convId, ...ownerFilter, messageCount: { $gt: 0 } },
          { $inc: { messageCount: -1 } }
        );
      }
      userMessage = existingTurn.userMessage;
    } else {
      userMessage = await createMessageWithSequence({
        ownerType: "guest",
        guestSessionId: guestSession._id,
        guestExpiresAt: guestSession.expiresAt,
        conversationId: convId,
        role: "user",
        content: message.content,
        status: "completed",
        requestId,
      });

      if (userMessage.sequence === 1 && conversation.title === "New Chat") {
        const nextTitle = deriveConversationTitle(message.text);
        await Conversation.updateOne(
          { _id: convId, ...ownerFilter },
          { $set: { title: nextTitle } }
        );
        conversation.title = nextTitle;
      }
    }

    return await startLockedAssistantStream({
      ownerType: "guest",
      guestSession: reservedSession,
      guestConfig,
      conversation,
      userMessage,
      requestId,
      lockRequestId,
      searchMode,
      isNewConversation,
      onPreProviderError: () =>
        releaseGuestReservation(guestSession._id, guestConfig),
      signal,
      config,
      searchConfig,
      toolConfig,
      toolRegistry,
      createStream,
      consumeStream,
      fetchImpl,
    });
  } catch (error) {
    if (reservedSession && !(error instanceof AppError && error.code === ERROR_CODES.CONCURRENT_GENERATION)) {
      await releaseGuestReservation(guestSession._id, guestConfig).catch(() => {});
    }
    await releaseGuestConversationLock(guestSession._id, convId, lockRequestId);
    throw error;
  }
}

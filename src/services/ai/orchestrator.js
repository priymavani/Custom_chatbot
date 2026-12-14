import "server-only";
import { getAiConfig } from "@/config/ai.config";
import { getGuestConfig } from "@/config/app.config";
import { SSE_EVENTS } from "@/lib/stream";
import { validateChatRequest } from "@/lib/validation";
import Conversation, { toPublicConversation } from "@/models/Conversation";
import Message, { toPublicMessage } from "@/models/Message";
import {
  consumeGroqStream,
  createGroqResponseStream,
} from "@/services/ai/groq.service";
import { buildContext } from "@/services/context/contextBuilder";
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
import { extractTextFromBlocks } from "@/validations/conversation.validation";
import { AppError, ERROR_CODES, isAbortError, normalizeError } from "@/utils/errorHandler";

const CHECKPOINT_INTERVAL_MS = 2000;
const CHECKPOINT_CHAR_THRESHOLD = 600;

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
    if (cachedText) {
      yield {
        event: SSE_EVENTS.TEXT_DELTA,
        data: { text: cachedText },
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
  isNewConversation = false,
  onPreProviderError = null,
  signal,
  config = getAiConfig(),
  createStream = createGroqResponseStream,
  consumeStream = consumeGroqStream,
}) {
  const isGuest = ownerType === "guest";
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

  try {
    const contextMessages = await getMessagesForContext(ownerFilter, convId, {
      limit: 40,
    });
    const effectiveMaxOutputTokens = isGuest
      ? Math.min(config.maxOutputTokens, guestConfig.maxOutputTokens)
      : config.maxOutputTokens;

    const context = buildContext({
      messages: contextMessages,
      config: {
        ...config,
        maxOutputTokens: effectiveMaxOutputTokens,
      },
    });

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
    streamResult = await createStream({
      model: config.model,
      instructions: context.instructions,
      input: context.input,
      maxOutputTokens: effectiveMaxOutputTokens,
      reasoningEffort: config.reasoningEffort,
      maxPreStreamRetries: config.requestLimits.maxPreStreamRetries,
      maxRetryAfterSeconds: config.requestLimits.maxRetryAfterSeconds,
      signal,
    });

    const assistantMsgId = String(assistantMessage._id);
    const rateLimitHeaders = streamResult?.rateLimitHeaders || null;

    async function* streamEvents() {
      let accumulatedText = "";
      let lastCheckpointText = "";
      let lastCheckpointAt = Date.now();
      let latestUsage = null;
      let finishReason = "stop";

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

        for await (const item of consumeStream(streamResult, { signal })) {
          if (signal?.aborted) {
            break;
          }

          if (item.type === "text.delta") {
            accumulatedText += item.text;
            yield {
              event: SSE_EVENTS.TEXT_DELTA,
              data: { text: item.text },
            };

            const now = Date.now();
            if (
              now - lastCheckpointAt >= CHECKPOINT_INTERVAL_MS ||
              accumulatedText.length - lastCheckpointText.length >= CHECKPOINT_CHAR_THRESHOLD
            ) {
              lastCheckpointAt = now;
              lastCheckpointText = accumulatedText;
              await updateMessageStreamingContent(assistantMsgId, {
                text: accumulatedText,
                status: "streaming",
              }).catch(() => {});
            }
          } else if (item.type === "usage") {
            latestUsage = item.usage;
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
          await updateMessageStreamingContent(assistantMsgId, {
            text: accumulatedText,
            status: "stopped",
            metadata: {
              provider: config.providerName,
              model: config.model,
              inputTokens: latestUsage?.inputTokens ?? null,
              outputTokens: latestUsage?.outputTokens ?? null,
              totalTokens: latestUsage?.totalTokens ?? null,
              finishReason: "stopped",
            },
          }).catch(() => {});
          return;
        }

        // Persist completed response BEFORE reporting completion to client
        await updateMessageStreamingContent(assistantMsgId, {
          text: accumulatedText,
          status: "completed",
          metadata: {
            provider: config.providerName,
            model: config.model,
            inputTokens: latestUsage?.inputTokens ?? null,
            outputTokens: latestUsage?.outputTokens ?? null,
            totalTokens: latestUsage?.totalTokens ?? null,
            finishReason,
          },
        });

        await Conversation.updateOne(
          { _id: convId, ...ownerFilter },
          { $set: { lastMessageAt: new Date() } }
        ).catch(() => {});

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
            text: accumulatedText,
            status: "stopped",
            metadata: {
              provider: config.providerName,
              model: config.model,
              finishReason: "stopped",
            },
          }).catch(() => {});
          return;
        }

        await updateMessageStreamingContent(assistantMsgId, {
          text: accumulatedText,
          status: "failed",
          metadata: {
            provider: config.providerName,
            model: config.model,
            finishReason: "error",
          },
        }).catch(() => {});

        const normalized = normalizeError(error);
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
    if (!providerCalled && typeof onPreProviderError === "function") {
      await onPreProviderError().catch(() => {});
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
    createStream = createGroqResponseStream,
    consumeStream = consumeGroqStream,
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

  const { conversationId, message, requestId } = validated;
  let conversation;
  let isNewConversation = false;

  if (!conversationId) {
    conversation = await createConversation(userId, {
      title: deriveConversationTitle(message.text),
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
          isNewConversation: false,
          signal,
          config,
          createStream,
          consumeStream,
        });
      }
    }

    const userMessage = await createMessageWithSequence({
      ownerType: "user",
      userId,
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

    return await startLockedAssistantStream({
      ownerType: "user",
      userId,
      conversation,
      userMessage,
      requestId,
      lockRequestId,
      isNewConversation,
      signal,
      config,
      createStream,
      consumeStream,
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
    createStream = createGroqResponseStream,
    consumeStream = consumeGroqStream,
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

  const { conversationId, message, requestId } = validated;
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
      isNewConversation,
      onPreProviderError: () =>
        releaseGuestReservation(guestSession._id, guestConfig),
      signal,
      config,
      createStream,
      consumeStream,
    });
  } catch (error) {
    if (reservedSession && !(error instanceof AppError && error.code === ERROR_CODES.CONCURRENT_GENERATION)) {
      await releaseGuestReservation(guestSession._id, guestConfig).catch(() => {});
    }
    await releaseGuestConversationLock(guestSession._id, convId, lockRequestId);
    throw error;
  }
}

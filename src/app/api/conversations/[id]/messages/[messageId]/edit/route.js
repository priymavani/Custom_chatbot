import { randomUUID } from "node:crypto";
import { getAiConfig } from "@/config/ai.config";
import { getGuestConfig } from "@/config/app.config";
import { getSearchConfig } from "@/config/search.config";
import { errorJsonResponse, getClientIp, readJsonBody } from "@/lib/apiResponse";
import {
  assertSameOrigin,
  getCurrentSession,
  getGuestTokenFromCookies,
} from "@/lib/auth";
import { createSseResponse } from "@/lib/sseResponse";
import {
  assertSearchModePermitted,
  startLockedAssistantStream,
} from "@/services/ai/orchestrator";
import {
  getOwnedConversationDoc,
  releaseConversationLock,
} from "@/services/conversation/conversation.service";
import {
  acquireGuestConversationLock,
  getOwnedGuestConversationDoc,
  guestOwnerFilter,
  releaseGuestConversationLock,
} from "@/services/guest/guestChat.service";
import {
  buildGuestUsagePayload,
  releaseGuestReservation,
  reserveGuestRequest,
  resolveGuestSessionFromToken,
} from "@/services/guest/guestSession.service";
import {
  editUserMessageAndTruncate,
  editUserMessageAndTruncateByOwner,
} from "@/services/message/message.service";
import {
  editMessageBodySchema,
  extractTextFromBlocks,
  parseValidation,
} from "@/validations/conversation.validation";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, context) {
  try {
    assertSameOrigin(request);
    const config = getAiConfig();
    const { id: conversationId, messageId } = await context.params;
    const authSession = await getCurrentSession();

    if (authSession) {
      const userId = String(authSession.user._id);
      const rateResult = await checkPersistentRateLimit(
        `chat:user:${userId}`,
        config.rateLimit
      );
      if (!rateResult.allowed) {
        throw new AppError(
          ERROR_CODES.RATE_LIMIT_EXCEEDED,
          "Rate limit exceeded. Please wait before sending another message.",
          {
            status: 429,
            retryable: true,
            retryAfterSeconds: rateResult.retryAfterSeconds,
          }
        );
      }

      const rawBody = await readJsonBody(request, {
        maxBytes: config.requestLimits.maxRequestBytes,
      });
      const input = parseValidation(editMessageBodySchema, rawBody);
      const requestId = input.requestId || `edit_${randomUUID()}`;
      const lockRequestId = `edit_${requestId}`;
      const newText = extractTextFromBlocks(input.content).trim();

      const editedUserMessage = await editUserMessageAndTruncate(
        userId,
        conversationId,
        messageId,
        newText,
        { lockRequestId }
      );

      const abortController = new AbortController();
      const onRequestAbort = () => abortController.abort();
      request.signal?.addEventListener("abort", onRequestAbort, { once: true });

      let orchestration;
      try {
        const conversation = await getOwnedConversationDoc(userId, conversationId);
        orchestration = await startLockedAssistantStream({
          ownerType: "user",
          userId,
          conversation,
          userMessage: {
            _id: editedUserMessage.id,
            sequence: editedUserMessage.sequence,
          },
          requestId,
          lockRequestId,
          searchMode: input.searchMode,
          isNewConversation: false,
          signal: abortController.signal,
          config,
        });
      } catch (error) {
        request.signal?.removeEventListener("abort", onRequestAbort);
        await releaseConversationLock(userId, conversationId, lockRequestId);
        if (abortController.signal.aborted || isAbortError(error)) {
          return new Response(null, { status: 499 });
        }
        throw error;
      }

      return createSseResponse(orchestration, request, abortController, onRequestAbort);
    }

    // Guest edit flow (strictly enforces guest quota and ownership)
    const guestConfig = getGuestConfig();
    if (!guestConfig.enabled) {
      throw new AppError(
        ERROR_CODES.GUEST_CHAT_DISABLED,
        "Guest chat is currently disabled. Please log in to continue.",
        { status: 401 }
      );
    }

    const token = await getGuestTokenFromCookies();
    const resolved = await resolveGuestSessionFromToken(token, guestConfig);
    if (!resolved.session || resolved.status === "invalid" || resolved.status === "migrated") {
      throw new AppError(
        ERROR_CODES.UNAUTHORIZED,
        "Authentication required. Please log in to continue.",
        { status: 401 }
      );
    }
    if (resolved.status === "expired") {
      throw new AppError(
        ERROR_CODES.GUEST_SESSION_EXPIRED,
        "Your guest session has expired. Please log in to continue.",
        { status: 401 }
      );
    }
    if (resolved.status === "exhausted") {
      return errorJsonResponse(
        new AppError(
          ERROR_CODES.GUEST_LIMIT_REACHED,
          "Log in or create an account to continue chatting.",
          { status: 403 }
        ),
        { extra: { guestUsage: buildGuestUsagePayload(resolved.session, guestConfig) } }
      );
    }

    const ipRate = await checkPersistentRateLimit(
      `guest:ip:${getClientIp(request)}`,
      guestConfig.ipRateLimit
    );
    if (!ipRate.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Too many guest requests. Please wait or log in.",
        { status: 429, retryable: true, retryAfterSeconds: ipRate.retryAfterSeconds }
      );
    }

    const rawBody = await readJsonBody(request, {
      maxBytes: config.requestLimits.maxRequestBytes,
    });
    const input = parseValidation(editMessageBodySchema, rawBody);
    const searchConfig = getSearchConfig();
    try {
      assertSearchModePermitted({
        ownerType: "guest",
        searchMode: input.searchMode,
        searchConfig,
      });
    } catch (searchError) {
      return errorJsonResponse(searchError, {
        extra: { requiresAuthentication: true },
      });
    }
    const newText = extractTextFromBlocks(input.content).trim();
    if (newText.length > guestConfig.maxMessageLength) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Message exceeds the maximum guest length of ${guestConfig.maxMessageLength} characters.`,
        { status: 400 }
      );
    }

    const requestId = input.requestId || `gedit_${randomUUID()}`;
    const lockRequestId = `gedit_${requestId}`;
    const guestSession = resolved.session;

    await acquireGuestConversationLock(guestSession._id, conversationId, lockRequestId);

    let reservedSession = null;
    try {
      reservedSession = await reserveGuestRequest(guestSession._id, guestConfig);
      const editedUserMessage = await editUserMessageAndTruncateByOwner(
        guestOwnerFilter(guestSession._id),
        conversationId,
        messageId,
        newText
      );

      const abortController = new AbortController();
      const onRequestAbort = () => abortController.abort();
      request.signal?.addEventListener("abort", onRequestAbort, { once: true });

      const conversation = await getOwnedGuestConversationDoc(
        guestSession._id,
        conversationId
      );
      const orchestration = await startLockedAssistantStream({
        ownerType: "guest",
        guestSession: reservedSession,
        guestConfig,
        conversation,
        userMessage: {
          _id: editedUserMessage.id,
          sequence: editedUserMessage.sequence,
        },
        requestId,
        lockRequestId,
        searchMode: input.searchMode,
        isNewConversation: false,
        onPreProviderError: () =>
          releaseGuestReservation(guestSession._id, guestConfig),
        signal: abortController.signal,
        config,
        searchConfig,
      });

      return createSseResponse(orchestration, request, abortController, onRequestAbort);
    } catch (error) {
      if (reservedSession) {
        await releaseGuestReservation(guestSession._id, guestConfig).catch(() => {});
      }
      await releaseGuestConversationLock(guestSession._id, conversationId, lockRequestId);
      if (isAbortError(error)) {
        return new Response(null, { status: 499 });
      }
      throw error;
    }
  } catch (error) {
    return errorJsonResponse(error);
  }
}

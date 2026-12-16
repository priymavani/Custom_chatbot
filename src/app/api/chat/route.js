import { getAiConfig } from "@/config/ai.config";
import { getGuestConfig } from "@/config/app.config";
import { errorJsonResponse, getClientIp, readJsonBody } from "@/lib/apiResponse";
import {
  assertSameOrigin,
  clearGuestCookie,
  getCurrentSession,
  getGuestTokenFromCookies,
  setGuestCookie,
} from "@/lib/auth";
import { createSseResponse } from "@/lib/sseResponse";
import {
  startAuthenticatedChatTurn,
  startGuestChatTurn,
} from "@/services/ai/orchestrator";
import {
  buildGuestUsagePayload,
  createGuestSession,
  resolveGuestSessionFromToken,
} from "@/services/guest/guestSession.service";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  let config;
  try {
    assertSameOrigin(request);
    config = getAiConfig();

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

      const payload = await readJsonBody(request, {
        maxBytes: config.requestLimits.maxRequestBytes,
      });

      const abortController = new AbortController();
      const onRequestAbort = () => abortController.abort();
      request.signal?.addEventListener("abort", onRequestAbort, { once: true });

      let orchestration;
      try {
        orchestration = await startAuthenticatedChatTurn(
          { userId, payload },
          { signal: abortController.signal, config }
        );
      } catch (error) {
        request.signal?.removeEventListener("abort", onRequestAbort);
        if (abortController.signal.aborted || isAbortError(error)) {
          return new Response(null, { status: 499 });
        }
        throw error;
      }

      return createSseResponse(orchestration, request, abortController, onRequestAbort);
    }

    // Guest chat flow
    const guestConfig = getGuestConfig();
    if (!guestConfig.enabled) {
      throw new AppError(
        ERROR_CODES.GUEST_CHAT_DISABLED,
        "Guest chat is currently disabled. Please log in to continue.",
        { status: 401 }
      );
    }

    const clientIp = getClientIp(request);
    const ipRate = await checkPersistentRateLimit(
      `guest:ip:${clientIp}`,
      guestConfig.ipRateLimit
    );
    if (!ipRate.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Too many guest requests from this network. Please wait or log in.",
        {
          status: 429,
          retryable: true,
          retryAfterSeconds: ipRate.retryAfterSeconds,
        }
      );
    }

    const globalGuestRate = await checkPersistentRateLimit(
      "guest:global:hour",
      guestConfig.sharedSafeguard
    );
    if (!globalGuestRate.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Guest capacity is temporarily busy. Please log in or try again shortly.",
        {
          status: 429,
          retryable: true,
          retryAfterSeconds: globalGuestRate.retryAfterSeconds,
        }
      );
    }

    const payload = await readJsonBody(request, {
      maxBytes: config.requestLimits.maxRequestBytes,
    });

    const existingToken = await getGuestTokenFromCookies();
    let guestSession = null;
    let newGuestCookie = null;

    if (existingToken) {
      const resolved = await resolveGuestSessionFromToken(existingToken, guestConfig);
      if (resolved.status === "expired") {
        const res = errorJsonResponse(
          new AppError(
            ERROR_CODES.GUEST_SESSION_EXPIRED,
            "Your guest session has expired. Log in or send a new message to start fresh.",
            { status: 401 }
          )
        );
        clearGuestCookie(res);
        return res;
      }

      if (resolved.status === "exhausted") {
        return errorJsonResponse(
          new AppError(
            ERROR_CODES.GUEST_LIMIT_REACHED,
            "Log in or create an account to continue chatting.",
            { status: 403 }
          ),
          {
            extra: {
              guestUsage: buildGuestUsagePayload(resolved.session, guestConfig),
            },
          }
        );
      }

      if (resolved.status === "active" && resolved.session) {
        guestSession = resolved.session;
      }
    }

    if (!guestSession) {
      const created = await createGuestSession(guestConfig);
      guestSession = created.session;
      newGuestCookie = { token: created.token, expiresAt: created.expiresAt };
    }

    const abortController = new AbortController();
    const onRequestAbort = () => abortController.abort();
    request.signal?.addEventListener("abort", onRequestAbort, { once: true });

    let orchestration;
    try {
      orchestration = await startGuestChatTurn(
        { guestSession, payload },
        { signal: abortController.signal, config, guestConfig }
      );
    } catch (error) {
      request.signal?.removeEventListener("abort", onRequestAbort);
      if (abortController.signal.aborted || isAbortError(error)) {
        return new Response(null, { status: 499 });
      }
      const errRes = errorJsonResponse(error, {
        extra:
          error?.code === ERROR_CODES.GUEST_LIMIT_REACHED
            ? { guestUsage: buildGuestUsagePayload(guestSession, guestConfig) }
            : error?.code === ERROR_CODES.SEARCH_NOT_ALLOWED
              ? { requiresAuthentication: true }
              : null,
      });
      if (newGuestCookie) {
        setGuestCookie(errRes, newGuestCookie.token, newGuestCookie.expiresAt);
      }
      return errRes;
    }

    const response = createSseResponse(
      orchestration,
      request,
      abortController,
      onRequestAbort
    );
    if (newGuestCookie) {
      setGuestCookie(response, newGuestCookie.token, newGuestCookie.expiresAt);
    }
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}

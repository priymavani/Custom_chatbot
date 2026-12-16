import "server-only";
import { SERPAPI_BASE_URL, getSearchConfig } from "@/config/search.config";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";

const ALLOWED_ENGINES = new Set(["google", "google_images"]);

export function sanitizeHttpUrl(value) {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export function extractDomainFromUrl(url) {
  try {
    const hostname = new URL(url).hostname || "";
    return hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

export function redactSerpApiSecrets(input) {
  if (!input) return "";
  return String(input).replace(/([?&]api_key=)[^&\s"']+/gi, "$1[REDACTED]");
}

function classifySerpApiError(status, payloadError) {
  const rawMessage = String(payloadError || "");
  const lower = rawMessage.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes("invalid api key") ||
    lower.includes("your account needs to be verified")
  ) {
    return new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "External search service authentication failed.",
      { status: 503, retryable: false }
    );
  }

  if (
    status === 429 ||
    lower.includes("run out of searches") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("exceeded")
  ) {
    return new AppError(
      ERROR_CODES.SEARCH_QUOTA_EXCEEDED,
      "External search quota has been temporarily exhausted.",
      { status: 429, retryable: false }
    );
  }

  if (status === 400 || lower.includes("missing query")) {
    return new AppError(
      ERROR_CODES.TOOL_VALIDATION_ERROR,
      "Invalid search query parameters.",
      { status: 400, retryable: false }
    );
  }

  return new AppError(
    ERROR_CODES.TOOL_EXECUTION_FAILED,
    "External search request failed. Please try again later.",
    { status: 502, retryable: true }
  );
}

/**
 * Executes a validated, timeout-bounded request against SerpAPI's fixed endpoint.
 */
export async function executeSerpApiRequest({
  engine,
  query,
  hl,
  gl,
  num,
  timeoutMs,
  signal,
  config = getSearchConfig(),
  fetchImpl = fetch,
}) {
  if (!ALLOWED_ENGINES.has(engine)) {
    throw new AppError(ERROR_CODES.TOOL_VALIDATION_ERROR, "Unsupported search engine.", {
      status: 400,
      retryable: false,
    });
  }

  if (!config?.hasApiKey || !config.apiKey) {
    throw new AppError(
      ERROR_CODES.SEARCH_UNAVAILABLE,
      "External search is not configured.",
      { status: 503, retryable: false }
    );
  }

  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    throw new AppError(ERROR_CODES.TOOL_VALIDATION_ERROR, "Search query cannot be empty.", {
      status: 400,
      retryable: false,
    });
  }

  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Search request was cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  const params = new URLSearchParams({
    engine,
    q: cleanQuery,
    api_key: config.apiKey,
    hl: hl || config.defaultHl || "en",
    output: "json",
  });

  if (gl || config.defaultGl) {
    params.set("gl", gl || config.defaultGl);
  }

  if (engine === "google" && Number.isFinite(num) && num > 0) {
    params.set("num", String(Math.min(10, Math.max(1, num))));
  }

  const endpointUrl = `${config.endpoint || SERPAPI_BASE_URL}?${params.toString()}`;
  const effectiveTimeout = timeoutMs || config.serpTimeoutMs || 15000;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeout);

  const onCallerAbort = () => controller.abort();
  signal?.addEventListener("abort", onCallerAbort, { once: true });

  try {
    const response = await fetchImpl(endpointUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      throw new AppError(
        ERROR_CODES.TOOL_EXECUTION_FAILED,
        "External search service returned an invalid response.",
        { status: 502, retryable: true }
      );
    }

    if (!response.ok) {
      throw classifySerpApiError(response.status, payload?.error);
    }

    if (payload?.error) {
      const lower = String(payload.error).toLowerCase();
      if (lower.includes("hasn't returned any results") || lower.includes("no results")) {
        return {
          ...payload,
          organic_results: [],
          images_results: [],
        };
      }
      throw classifySerpApiError(response.status, payload.error);
    }

    return payload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (timedOut) {
      throw new AppError(
        ERROR_CODES.TOOL_TIMEOUT,
        "External search request timed out.",
        { status: 504, retryable: true }
      );
    }

    if (signal?.aborted || isAbortError(error)) {
      throw new AppError(
        ERROR_CODES.REQUEST_ABORTED,
        "External search request was cancelled.",
        { status: 499, retryable: false }
      );
    }

    throw new AppError(
      ERROR_CODES.TOOL_EXECUTION_FAILED,
      "Unable to reach the external search provider.",
      { status: 502, retryable: true }
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  }
}

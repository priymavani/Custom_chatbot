import "server-only";
import { getAiConfig } from "@/config/ai.config";
import { getSystemPrompt } from "@/prompts/systemPrompt";
import { extractMessageText } from "@/lib/validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const MESSAGE_OVERHEAD_TOKENS = 4;

/**
 * Estimates token count using a ~4 characters per token heuristic plus per-message framing overhead.
 * Limitation: character-based estimation can differ by ~15-30% from exact BPE tokenization on
 * dense code, punctuation, or non-ASCII text.
 */
export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 4);
}

export function estimateMessageTokens(text) {
  return estimateTokens(text) + MESSAGE_OVERHEAD_TOKENS;
}

/**
 * Groups chronological messages into complete conversational turns ([user, assistant] pairs
 * when adjacent, or single-message turns otherwise) so trimming drops full turns cleanly.
 */
function groupIntoTurns(messages) {
  const turns = [];
  let i = 0;

  while (i < messages.length) {
    const current = messages[i];
    const next = messages[i + 1];

    if (current.role === "user" && next && next.role === "assistant") {
      turns.push([current, next]);
      i += 2;
    } else {
      turns.push([current]);
      i += 1;
    }
  }

  return turns;
}

/**
 * Builds the server-controlled system instructions and token-budgeted input array
 * for the Groq Responses API from server-retrieved conversation history.
 *
 * Status policy:
 * - "failed" or "streaming"/"pending" messages are excluded from context.
 * - "stopped" partial assistant responses with non-empty text are retained so
 *   follow-up turns stay coherent with what the user already saw.
 */
export function buildContext({ messages, config = getAiConfig(), systemPrompt = getSystemPrompt() }) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Conversation messages are required.", {
      status: 400,
    });
  }

  const normalizedMessages = [];
  const seenIds = new Set();

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || (msg.role !== "user" && msg.role !== "assistant")) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        "Only 'user' and 'assistant' roles are permitted in conversation history.",
        { status: 400 }
      );
    }

    // Skip failed or incomplete in-flight assistant messages in persisted history
    if (
      msg.status === "failed" ||
      msg.status === "error" ||
      msg.status === "streaming" ||
      msg.status === "pending"
    ) {
      continue;
    }

    const text = extractMessageText(msg.content).trim();
    if (!text) {
      continue;
    }

    if (msg.id && seenIds.has(msg.id)) {
      continue;
    }
    if (msg.id) {
      seenIds.add(msg.id);
    }

    normalizedMessages.push({
      id: msg.id || `msg_${i + 1}`,
      role: msg.role,
      content: text,
    });
  }

  const latestMessage = normalizedMessages[normalizedMessages.length - 1];
  if (!latestMessage || latestMessage.role !== "user") {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "The latest message in the conversation must be a user message.",
      { status: 400 }
    );
  }

  const totalBudget = config.contextTokenBudget;
  const reservedOutputTokens = config.maxOutputTokens;
  const availableInputBudget = totalBudget - reservedOutputTokens;

  if (availableInputBudget <= 0) {
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      "Server context token budget must exceed AI_MAX_OUTPUT_TOKENS.",
      { status: 500 }
    );
  }

  const systemTokens = estimateMessageTokens(systemPrompt);
  const latestTokens = estimateMessageTokens(latestMessage.content);

  if (systemTokens + latestTokens > availableInputBudget) {
    throw new AppError(
      ERROR_CODES.CONTEXT_BUDGET_EXCEEDED,
      "Your message exceeds the available context token budget. Please shorten it and try again.",
      { status: 400 }
    );
  }

  const remainingHistoryBudget = availableInputBudget - systemTokens - latestTokens;
  const earlierMessages = normalizedMessages.slice(0, -1);
  const turns = groupIntoTurns(earlierMessages);

  const selectedTurns = [];
  let historyTokensUsed = 0;

  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    const turnTokens = turn.reduce((sum, item) => sum + estimateMessageTokens(item.content), 0);

    if (historyTokensUsed + turnTokens <= remainingHistoryBudget) {
      selectedTurns.unshift(turn);
      historyTokensUsed += turnTokens;
    } else {
      break;
    }
  }

  const includedHistory = selectedTurns.flat();
  const includedMessages = [...includedHistory, latestMessage];

  const input = includedMessages.map((msg) => ({
    role: msg.role,
    content: msg.content,
  }));

  const estimatedInputTokens = systemTokens + historyTokensUsed + latestTokens;

  return {
    instructions: systemPrompt,
    input,
    stats: {
      totalBudget,
      reservedOutputTokens,
      availableInputBudget,
      estimatedInputTokens,
      totalMessagesReceived: normalizedMessages.length,
      includedMessagesCount: includedMessages.length,
      trimmedMessagesCount: normalizedMessages.length - includedMessages.length,
    },
  };
}

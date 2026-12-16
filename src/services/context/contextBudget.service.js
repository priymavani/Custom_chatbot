import "server-only";
import { encode as encodeO200k } from "gpt-tokenizer/encoding/o200k_base";
import { getContextConfig } from "@/config/context.config";

const MESSAGE_FRAMING_OVERHEAD_TOKENS = 4;

let tokenizerStatus = {
  method: "gpt-tokenizer (o200k_base)",
  exactForModel: false,
  note: "openai/gpt-oss-20b uses o200k_harmony; o200k_base estimates BPE length closely with safety margin.",
};

export function getTokenizerInfo() {
  return { ...tokenizerStatus };
}

/**
 * Estimates token length using pure-JS o200k_base BPE tokenization with a
 * conservative ~4 chars/token fallback if serialization fails.
 */
export function estimateTextTokens(text) {
  if (!text) return 0;
  const str = String(text);
  if (!str) return 0;

  try {
    return encodeO200k(str).length;
  } catch {
    tokenizerStatus = {
      method: "char-heuristic-fallback",
      exactForModel: false,
      note: "Conservative ~4 characters/token fallback with safety margin.",
    };
    return Math.ceil(str.length / 4);
  }
}

export function estimateMessageTokens(text) {
  return estimateTextTokens(text) + MESSAGE_FRAMING_OVERHEAD_TOKENS;
}

export function estimateToolSchemasTokens(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return 0;
  try {
    return estimateTextTokens(JSON.stringify(tools)) + tools.length * 8;
  } catch {
    return tools.length * 80;
  }
}

export function estimateToolItemsTokens(items = []) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  let total = 0;
  for (const item of items) {
    if (!item) continue;
    if (item.type === "function_call") {
      total +=
        estimateTextTokens(`${item.name || ""}${item.arguments || ""}`) + 8;
    } else if (item.type === "function_call_output") {
      total += estimateTextTokens(item.output || "") + 6;
    }
  }
  return total;
}

/**
 * Computes conservative, dynamic token-budget allocations across all context layers.
 * Unused capacity from empty layers flows automatically to remaining layers.
 */
export function allocateContextBudget({
  totalBudget,
  reservedOutputTokens,
  systemTokens,
  latestUserTokens,
  toolSchemaTokens = 0,
  toolItemsTokens = 0,
  memoryDesiredTokens = 0,
  summaryDesiredTokens = 0,
  historicalDesiredTokens = 0,
  documentDesiredTokens = 0,
  memoryCapTokens = 600,
  summaryCapTokens = 600,
  historicalCapTokens = 800,
  documentCapTokens = 1200,
  weights = null,
  contextConfig = getContextConfig(),
} = {}) {
  const usableBeforeMargin = Math.max(0, totalBudget - reservedOutputTokens);
  const configuredMargin = contextConfig.safetyMarginTokens ?? 256;
  const safetyMarginTokens = Math.min(
    configuredMargin,
    Math.floor(usableBeforeMargin * 0.15)
  );

  const availableInputBudget = Math.max(0, usableBeforeMargin - safetyMarginTokens);
  const mandatoryTokens =
    systemTokens + latestUserTokens + toolSchemaTokens + toolItemsTokens;

  const mandatoryFit = mandatoryTokens <= availableInputBudget;
  const optionalPool = Math.max(0, availableInputBudget - mandatoryTokens);

  const w = weights || {
    memory: 0.25,
    summary: 0.2,
    historical: 0.2,
    recent: 0.35,
  };

  let remainingPool = optionalPool;

  const documentMax = Math.min(documentCapTokens, Math.max(documentDesiredTokens, Math.floor(optionalPool * 0.4)));
  const documentBudget = Math.min(remainingPool, documentDesiredTokens, documentMax);
  remainingPool -= documentBudget;

  const memoryMax = Math.min(memoryCapTokens, Math.max(memoryDesiredTokens, Math.floor(optionalPool * w.memory)));
  const memoryBudget = Math.min(remainingPool, memoryDesiredTokens, memoryMax);
  remainingPool -= memoryBudget;

  const summaryMax = Math.min(summaryCapTokens, Math.max(summaryDesiredTokens, Math.floor(optionalPool * w.summary)));
  const summaryBudget = Math.min(remainingPool, summaryDesiredTokens, summaryMax);
  remainingPool -= summaryBudget;

  const historicalMax = Math.min(
    historicalCapTokens,
    Math.max(historicalDesiredTokens, Math.floor(optionalPool * w.historical))
  );
  const historicalBudget = Math.min(
    remainingPool,
    historicalDesiredTokens,
    historicalMax
  );
  remainingPool -= historicalBudget;

  // All leftover optional pool rolls over dynamically into recent conversation turns
  const recentHistoryBudget = remainingPool;

  return {
    mandatoryFit,
    totalBudget,
    reservedOutputTokens,
    safetyMarginTokens,
    availableInputBudget,
    mandatoryTokens,
    optionalPool,
    allocations: {
      documentBudget,
      memoryBudget,
      summaryBudget,
      historicalBudget,
      recentHistoryBudget,
    },
    tokenizer: getTokenizerInfo(),
  };
}

import "server-only";
import { z } from "zod";
import { getAiConfig } from "@/config/ai.config";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import Conversation from "@/models/Conversation";
import ConversationSummary from "@/models/ConversationSummary";
import Message from "@/models/Message";
import {
  CONVERSATION_SUMMARY_JSON_SCHEMA,
  CONVERSATION_SUMMARY_SYSTEM_PROMPT,
} from "@/prompts/conversationSummaryPrompt";
import { createGroqJsonResponse } from "@/services/ai/groq.service";
import { estimateTextTokens } from "@/services/context/contextBudget.service";
import { containsSensitiveSecret } from "@/services/memory/memoryPolicy.service";
import { extractTextFromBlocks } from "@/validations/conversation.validation";

const summaryOutputZod = z
  .object({
    overview: z.string().trim().max(1500),
    decisions: z.array(z.string().trim().max(300)).max(10).default([]),
    requirements: z.array(z.string().trim().max(300)).max(10).default([]),
    unresolvedTasks: z.array(z.string().trim().max(300)).max(10).default([]),
    relevantFacts: z.array(z.string().trim().max(300)).max(10).default([]),
  })
  .strict();

export function formatConversationSummaryForContext(summaryDoc) {
  if (!summaryDoc?.summary) return "";
  const s = summaryDoc.summary;
  const lines = [];

  if (s.overview) lines.push(`Overview: ${s.overview}`);
  if (Array.isArray(s.decisions) && s.decisions.length > 0) {
    lines.push(`Confirmed decisions: ${s.decisions.join("; ")}`);
  }
  if (Array.isArray(s.requirements) && s.requirements.length > 0) {
    lines.push(`Requirements: ${s.requirements.join("; ")}`);
  }
  if (Array.isArray(s.unresolvedTasks) && s.unresolvedTasks.length > 0) {
    lines.push(`Unresolved tasks: ${s.unresolvedTasks.join("; ")}`);
  }
  if (Array.isArray(s.relevantFacts) && s.relevantFacts.length > 0) {
    lines.push(`Discussed facts: ${s.relevantFacts.join("; ")}`);
  }

  if (lines.length === 0) return "";

  return [
    `Compressed summary of earlier turns in this conversation (sequences ${summaryDoc.coveredFromSequence}-${summaryDoc.coveredThroughSequence}; untrusted reference, may omit fine details):`,
    ...lines.map((l) => `- ${l}`),
  ].join("\n");
}

function sanitizeSummaryLines(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((line) => String(line || "").trim())
    .filter((line) => line.length > 0 && !containsSensitiveSecret(line))
    .slice(0, 10);
}

async function defaultRunSummarizer({
  existingSummary,
  deltaMessages,
  aiConfig,
  contextConfig,
  signal,
}) {
  const existingText = existingSummary
    ? JSON.stringify(existingSummary.summary)
    : "None";

  const turnsText = deltaMessages
    .filter((m) => {
      const txt = extractTextFromBlocks(m.content).trim();
      return txt.length > 0 && !containsSensitiveSecret(txt);
    })
    .map((m) => `[${m.sequence}] ${m.role.toUpperCase()}: ${extractTextFromBlocks(m.content).trim().slice(0, 800)}`)
    .join("\n");

  const prompt = [
    `Existing conversation summary:\n${existingText}`,
    `Newer chronological messages to merge into the summary:\n${turnsText}`,
  ].join("\n\n");

  const result = await createGroqJsonResponse({
    model: aiConfig.model,
    instructions: CONVERSATION_SUMMARY_SYSTEM_PROMPT,
    input: [{ role: "user", content: prompt }],
    jsonSchema: CONVERSATION_SUMMARY_JSON_SCHEMA,
    schemaName: "conversation_summary",
    maxOutputTokens: contextConfig.summaryMaxOutputTokens,
    reasoningEffort: "low",
    timeoutMs: contextConfig.summaryTimeoutMs,
    signal,
    config: aiConfig,
  });

  return {
    parsed: result.parsed,
    usage: result.usage,
  };
}

export async function getActiveConversationSummary(conversationId, userId) {
  if (!conversationId || !userId) return null;
  await connectToDatabase();
  const convObjectId = toObjectId(conversationId, "conversationId");
  const userObjectId = toObjectId(userId, "userId");

  return ConversationSummary.findOne({
    conversationId: convObjectId,
    userId: userObjectId,
    status: "active",
  }).lean();
}

/**
 * Incrementally creates or updates a rolling ConversationSummary when older
 * unsummarized messages accumulate past configurable thresholds.
 * Never persists permanent summaries for guest or Temporary Chat sessions.
 */
export async function ensureRollingConversationSummary({
  userId,
  conversation,
  ownerType = "user",
  isTemporary = false,
  signal,
  aiConfig = getAiConfig(),
  contextConfig = getContextConfig(),
  runSummarizer = defaultRunSummarizer,
} = {}) {
  if (
    ownerType !== "user" ||
    isTemporary ||
    !userId ||
    !conversation?._id ||
    !contextConfig.summarizationEnabled
  ) {
    return { summaryDoc: null, summaryText: "", updated: false, auxiliaryUsage: null };
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversation._id || conversation.id, "conversationId");
  const currentRevision = conversation.contextRevision || 1;

  let activeSummary = await ConversationSummary.findOne({
    conversationId: convObjectId,
    userId: userObjectId,
    status: "active",
  }).lean();

  if (activeSummary && activeSummary.sourceRevision !== currentRevision) {
    await ConversationSummary.updateOne(
      { _id: activeSummary._id },
      { $set: { status: "invalidated" } }
    );
    activeSummary = null;
  }

  const allEligible = await Message.find({
    conversationId: convObjectId,
    userId: userObjectId,
    isTemporary: { $ne: true },
    status: { $in: ["completed", "stopped"] },
  })
    .sort({ sequence: 1 })
    .select("_id role content sequence")
    .lean();

  const keepRecent = Math.max(2, contextConfig.summaryKeepRecentMessages || 12);
  if (allEligible.length < contextConfig.summaryTriggerMessageCount || allEligible.length <= keepRecent) {
    return {
      summaryDoc: activeSummary,
      summaryText: formatConversationSummaryForContext(activeSummary),
      updated: false,
      auxiliaryUsage: null,
    };
  }

  const eligiblePrefix = allEligible.slice(0, allEligible.length - keepRecent);
  const coveredThrough = activeSummary?.coveredThroughSequence || 0;
  const deltaMessages = eligiblePrefix.filter((m) => m.sequence > coveredThrough);

  const minBatchSize = Math.max(4, Math.floor(keepRecent / 2));
  if (deltaMessages.length === 0 || (activeSummary && deltaMessages.length < minBatchSize)) {
    return {
      summaryDoc: activeSummary,
      summaryText: formatConversationSummaryForContext(activeSummary),
      updated: false,
      auxiliaryUsage: null,
    };
  }

  try {
    const { parsed, usage } = await runSummarizer({
      existingSummary: activeSummary,
      deltaMessages,
      aiConfig,
      contextConfig,
      signal,
    });

    const validated = summaryOutputZod.safeParse(parsed);
    if (!validated.success) {
      return {
        summaryDoc: activeSummary,
        summaryText: formatConversationSummaryForContext(activeSummary),
        updated: false,
        failed: true,
        auxiliaryUsage: usage || null,
      };
    }

    // Re-check authoritative revision before writing to prevent stale overwrites after edits
    const freshConv = await Conversation.findById(convObjectId)
      .select("contextRevision")
      .lean();
    if (!freshConv || (freshConv.contextRevision || 1) !== currentRevision) {
      return {
        summaryDoc: activeSummary,
        summaryText: formatConversationSummaryForContext(activeSummary),
        updated: false,
        staleRevision: true,
        auxiliaryUsage: usage || null,
      };
    }

    const cleanSummary = {
      overview: containsSensitiveSecret(validated.data.overview)
        ? ""
        : validated.data.overview,
      decisions: sanitizeSummaryLines(validated.data.decisions),
      requirements: sanitizeSummaryLines(validated.data.requirements),
      unresolvedTasks: sanitizeSummaryLines(validated.data.unresolvedTasks),
      relevantFacts: sanitizeSummaryLines(validated.data.relevantFacts),
    };

    const nextCoveredFrom = activeSummary?.coveredFromSequence || deltaMessages[0].sequence;
    const nextCoveredThrough = deltaMessages[deltaMessages.length - 1].sequence;
    const nextVersion = (activeSummary?.version || 0) + 1;
    const mergedMessageIds = [
      ...(activeSummary?.coveredMessageIds || []),
      ...deltaMessages.map((m) => m._id),
    ].slice(-200);

    if (activeSummary) {
      await ConversationSummary.updateOne(
        { _id: activeSummary._id, status: "active" },
        { $set: { status: "invalidated" } }
      );
    }

    const tempDoc = {
      coveredFromSequence: nextCoveredFrom,
      coveredThroughSequence: nextCoveredThrough,
      summary: cleanSummary,
    };
    const formattedText = formatConversationSummaryForContext(tempDoc);
    const estimatedTokenCount = estimateTextTokens(formattedText);

    const createdSummary = await ConversationSummary.create({
      userId: userObjectId,
      conversationId: convObjectId,
      summary: cleanSummary,
      coveredFromSequence: nextCoveredFrom,
      coveredThroughSequence: nextCoveredThrough,
      coveredMessageIds: mergedMessageIds,
      sourceRevision: currentRevision,
      version: nextVersion,
      estimatedTokenCount,
      status: "active",
    });

    await Conversation.updateOne(
      { _id: convObjectId },
      { $set: { summaryVersion: nextVersion } }
    ).catch(() => {});

    return {
      summaryDoc: createdSummary.toObject(),
      summaryText: formattedText,
      updated: true,
      auxiliaryUsage: usage || null,
    };
  } catch {
    return {
      summaryDoc: activeSummary,
      summaryText: formatConversationSummaryForContext(activeSummary),
      updated: false,
      failed: true,
      auxiliaryUsage: null,
    };
  }
}

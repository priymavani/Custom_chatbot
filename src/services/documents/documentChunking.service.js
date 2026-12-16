import "server-only";
import crypto from "node:crypto";
import { getAttachmentConfig } from "@/config/attachment.config";
import { estimateTextTokens as estimateTokenCount } from "@/services/context/contextBudget.service";

function computeChunkHash(attachmentId, chunkIndex, text) {
  return crypto
    .createHash("sha256")
    .update(`${attachmentId}:${chunkIndex}:${text}`)
    .digest("hex");
}

function splitSegmentIntoParagraphChunks(segment, { chunkTokens, overlapTokens }) {
  const rawText = String(segment.text || "").trim();
  if (!rawText) return [];

  if (estimateTokenCount(rawText) <= chunkTokens) {
    return [
      {
        text: rawText,
        pageStart: segment.pageStart ?? null,
        pageEnd: segment.pageEnd ?? null,
        sectionTitle: segment.sectionTitle ?? null,
        lineStart: segment.lineStart ?? null,
        lineEnd: segment.lineEnd ?? null,
      },
    ];
  }

  const paragraphs = rawText.split(/\n{2,}/).filter((p) => p.trim());
  const parts = paragraphs.length > 1 ? paragraphs : rawText.split(/(?<=[.!?])\s+|\n/);
  const result = [];
  let currentParts = [];
  let currentTokens = 0;

  const flush = () => {
    const joined = currentParts.join("\n\n").trim();
    if (!joined) return;
    result.push({
      text: joined,
      pageStart: segment.pageStart ?? null,
      pageEnd: segment.pageEnd ?? null,
      sectionTitle: segment.sectionTitle ?? null,
      lineStart: segment.lineStart ?? null,
      lineEnd: segment.lineEnd ?? null,
    });
  };

  for (const part of parts) {
    const cleanPart = part.trim();
    if (!cleanPart) continue;
    const partTokens = estimateTokenCount(cleanPart);

    // Hard-split a single massive unbroken block so chunks stay bounded
    if (partTokens > chunkTokens) {
      if (currentParts.length > 0) {
        flush();
        currentParts = [];
        currentTokens = 0;
      }
      const approxCharsPerChunk = Math.max(400, chunkTokens * 3);
      const step = Math.max(200, approxCharsPerChunk - overlapTokens * 3);
      for (let start = 0; start < cleanPart.length; start += step) {
        const piece = cleanPart.slice(start, start + approxCharsPerChunk).trim();
        if (piece) {
          result.push({
            text: piece,
            pageStart: segment.pageStart ?? null,
            pageEnd: segment.pageEnd ?? null,
            sectionTitle: segment.sectionTitle ?? null,
            lineStart: segment.lineStart ?? null,
            lineEnd: segment.lineEnd ?? null,
          });
        }
        if (start + approxCharsPerChunk >= cleanPart.length) break;
      }
      continue;
    }

    if (currentTokens + partTokens > chunkTokens && currentParts.length > 0) {
      flush();
      // Keep tail overlap within overlapTokens budget
      const overlapParts = [];
      let overlapCount = 0;
      for (let idx = currentParts.length - 1; idx >= 0; idx -= 1) {
        const t = estimateTokenCount(currentParts[idx]);
        if (overlapCount + t > overlapTokens) break;
        overlapParts.unshift(currentParts[idx]);
        overlapCount += t;
      }
      currentParts = overlapParts;
      currentTokens = overlapCount;
    }

    currentParts.push(cleanPart);
    currentTokens += partTokens;
  }

  if (currentParts.length > 0) {
    flush();
  }

  return result;
}

export function buildDocumentChunks(
  extractionResult,
  {
    attachmentId,
    config = getAttachmentConfig(),
  } = {}
) {
  const chunkTokens = config.documentChunkTokens || 400;
  const overlapTokens = Math.min(chunkTokens - 20, config.documentChunkOverlapTokens || 60);
  const maxChunks = config.documentMaxChunks || 150;

  const segments = Array.isArray(extractionResult?.segments)
    ? extractionResult.segments
    : [];
  const rawChunks = [];

  for (const segment of segments) {
    const pieces = splitSegmentIntoParagraphChunks(segment, {
      chunkTokens,
      overlapTokens,
    });
    for (const piece of pieces) {
      rawChunks.push(piece);
      if (rawChunks.length >= maxChunks) break;
    }
    if (rawChunks.length >= maxChunks) break;
  }

  const totalCreated = rawChunks.length;
  const warnings = [...(extractionResult?.warnings || [])];
  let isTruncated = Boolean(extractionResult?.isTruncated);

  // Detect if remaining segments were dropped due to DOCUMENT_MAX_CHUNKS
  if (totalCreated >= maxChunks && segments.length > 0) {
    const lastSegment = segments[segments.length - 1];
    const lastChunkText = rawChunks[rawChunks.length - 1]?.text || "";
    if (!lastSegment.text.includes(lastChunkText.slice(-40))) {
      isTruncated = true;
      warnings.push(
        `Document indexing capped at ${maxChunks} chunks; remaining sections were not indexed.`
      );
    }
  }

  const chunks = rawChunks.map((chunk, chunkIndex) => ({
    chunkIndex,
    text: chunk.text,
    pageStart: chunk.pageStart,
    pageEnd: chunk.pageEnd,
    sectionTitle: chunk.sectionTitle,
    lineStart: chunk.lineStart,
    lineEnd: chunk.lineEnd,
    estimatedTokenCount: estimateTokenCount(chunk.text),
    sourceHash: computeChunkHash(String(attachmentId || "doc"), chunkIndex, chunk.text),
  }));

  return {
    chunks,
    isTruncated,
    warnings: Array.from(new Set(warnings)),
  };
}

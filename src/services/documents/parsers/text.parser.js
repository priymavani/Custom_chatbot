import "server-only";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const LINES_PER_SEGMENT = 80;

export async function parseTextBuffer(
  buffer,
  { extension = "txt", maxCharacters = 500000 } = {}
) {
  const raw = buffer.toString("utf8").replace(/\r\n/g, "\n");
  if (!raw.trim()) {
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Document contains no extractable text.",
      { status: 422, retryable: false }
    );
  }

  const warnings = [];
  let isTruncated = false;
  let text = raw;
  if (raw.length > maxCharacters) {
    text = raw.slice(0, maxCharacters);
    isTruncated = true;
    warnings.push(`Extracted text was truncated at ${maxCharacters} characters.`);
  }

  const lines = text.split("\n");
  const isMarkdown = extension === "md";
  const segments = [];

  if (isMarkdown) {
    let currentTitle = null;
    let currentStart = 1;
    let bufferLines = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const headingMatch = line.match(/^#{1,4}\s+(.+)/);
      if (headingMatch && bufferLines.length > 0) {
        segments.push({
          text: bufferLines.join("\n").trim(),
          pageStart: null,
          pageEnd: null,
          sectionTitle: currentTitle,
          lineStart: currentStart,
          lineEnd: i,
        });
        bufferLines = [];
        currentStart = i + 1;
        currentTitle = headingMatch[1].trim().slice(0, 200);
      } else if (headingMatch && bufferLines.length === 0 && !currentTitle) {
        currentTitle = headingMatch[1].trim().slice(0, 200);
      }
      bufferLines.push(line);
    }

    if (bufferLines.length > 0) {
      const finalChunk = bufferLines.join("\n").trim();
      if (finalChunk) {
        segments.push({
          text: finalChunk,
          pageStart: null,
          pageEnd: null,
          sectionTitle: currentTitle,
          lineStart: currentStart,
          lineEnd: lines.length,
        });
      }
    }
  } else {
    for (let start = 0; start < lines.length; start += LINES_PER_SEGMENT) {
      const slice = lines.slice(start, start + LINES_PER_SEGMENT);
      const blockText = slice.join("\n").trimEnd();
      if (!blockText.trim()) continue;
      segments.push({
        text: blockText,
        pageStart: null,
        pageEnd: null,
        sectionTitle:
          segments.length === 0
            ? `Lines ${start + 1}-${start + slice.length}`
            : `Lines ${start + 1}-${start + slice.length}`,
        lineStart: start + 1,
        lineEnd: start + slice.length,
      });
    }
  }

  return {
    parserType: "text",
    pageCount: null,
    metadata: { extension, lineCount: lines.length },
    segments,
    extractedCharacterCount: text.length,
    isTruncated,
    warnings,
    csvSummary: null,
  };
}

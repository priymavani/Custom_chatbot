import "server-only";
import JSZip from "jszip";
import mammoth from "mammoth";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 30;
const MAX_ZIP_ENTRIES = 500;

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function htmlToStructuredSections(html) {
  const normalized = String(html || "")
    .replace(/<tr[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<\/(p|div|li|blockquote)>/gi, "\n")
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, inner) => {
      const clean = decodeHtmlEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
      return `\n### ${"#".repeat(Math.min(3, Number(level)))}${clean ? ` ${clean}` : ""}\n`;
    })
    .replace(/<[^>]+>/g, " ");

  const text = decodeHtmlEntities(normalized)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const sections = [];
  const blocks = text.split(/\n(?=###+\s+)/);
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const firstLineBreak = trimmed.indexOf("\n");
    if (trimmed.startsWith("#")) {
      const headingLine =
        firstLineBreak === -1 ? trimmed : trimmed.slice(0, firstLineBreak);
      const body = firstLineBreak === -1 ? "" : trimmed.slice(firstLineBreak + 1).trim();
      const title = headingLine.replace(/^#+\s*/, "").trim().slice(0, 200);
      sections.push({
        sectionTitle: title || null,
        text: body ? `${title}\n\n${body}` : title,
      });
    } else {
      sections.push({
        sectionTitle: null,
        text: trimmed,
      });
    }
  }

  return sections;
}

export async function parseDocxBuffer(
  buffer,
  { maxCharacters = 500000 } = {}
) {
  try {
    // Inspect OOXML archive structure BEFORE mammoth decompresses anything to guard against zip bombs
    const zip = await JSZip.loadAsync(buffer);
    const entryNames = Object.keys(zip.files);

    if (entryNames.length > MAX_ZIP_ENTRIES) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_TOO_LARGE,
        "DOCX archive contains too many internal entries.",
        { status: 413, retryable: false }
      );
    }

    if (!zip.files["word/document.xml"]) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
        "Invalid DOCX archive: missing word/document.xml.",
        { status: 400, retryable: false }
      );
    }

    let totalUncompressed = 0;
    for (const name of entryNames) {
      const entry = zip.files[name];
      if (!entry || entry.dir) continue;
      // Only decompress XML/text parts to verify size safely; skip binary media payloads
      if (name.endsWith(".xml") || name.endsWith(".rels")) {
        const bytes = await entry.async("uint8array");
        totalUncompressed += bytes.byteLength;
        if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
          throw new AppError(
            ERROR_CODES.DOCUMENT_TOO_LARGE,
            "DOCX decompressed XML size exceeds safe processing limits.",
            { status: 413, retryable: false }
          );
        }
      }
    }

    if (buffer.length > 0 && totalUncompressed / buffer.length > MAX_COMPRESSION_RATIO && totalUncompressed > 5 * 1024 * 1024) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_TOO_LARGE,
        "DOCX compression ratio exceeds safe limits.",
        { status: 413, retryable: false }
      );
    }

    const result = await mammoth.convertToHtml(
      { buffer },
      {
        ignoreEmptyParagraphs: true,
        convertImage: mammoth.images.imgElement(() => ({ src: "" })),
      }
    );

    const sections = htmlToStructuredSections(result.value);
    const segments = [];
    let totalChars = 0;
    let isTruncated = false;
    const warnings = [];

    for (const sec of sections) {
      if (!sec.text) continue;
      if (totalChars + sec.text.length > maxCharacters) {
        const remaining = Math.max(0, maxCharacters - totalChars);
        if (remaining > 0) {
          segments.push({
            text: sec.text.slice(0, remaining),
            pageStart: null,
            pageEnd: null,
            sectionTitle: sec.sectionTitle,
            lineStart: null,
            lineEnd: null,
          });
          totalChars += remaining;
        }
        isTruncated = true;
        warnings.push(`Extracted DOCX text was truncated at ${maxCharacters} characters.`);
        break;
      }

      segments.push({
        text: sec.text,
        pageStart: null,
        pageEnd: null,
        sectionTitle: sec.sectionTitle,
        lineStart: null,
        lineEnd: null,
      });
      totalChars += sec.text.length;
    }

    if (segments.length === 0) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
        "DOCX file contains no extractable text.",
        { status: 422, retryable: false }
      );
    }

    return {
      parserType: "docx",
      pageCount: null,
      metadata: {},
      segments,
      extractedCharacterCount: totalChars,
      isTruncated,
      warnings,
      csvSummary: null,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Failed to extract content from DOCX document.",
      { status: 422, retryable: false, cause: error }
    );
  }
}

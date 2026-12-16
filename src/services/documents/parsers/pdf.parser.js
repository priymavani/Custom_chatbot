import "server-only";
import { extractText, getDocumentProxy, getMeta } from "unpdf";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export async function parsePdfBuffer(
  buffer,
  { maxPages = 150, maxCharacters = 500000 } = {}
) {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
    const totalPages = Number(pdf.numPages || 0);

    if (totalPages === 0) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
        "PDF document contains no pages.",
        { status: 400, retryable: false }
      );
    }

    if (totalPages > maxPages) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_TOO_LARGE,
        `PDF exceeds the maximum supported limit of ${maxPages} pages (received ${totalPages}).`,
        { status: 413, retryable: false }
      );
    }

    const [{ text: pageTexts }, metaResult] = await Promise.all([
      extractText(pdf, { mergePages: false }),
      getMeta(pdf).catch(() => ({ info: {} })),
    ]);

    const pages = [];
    let totalChars = 0;
    let isTruncated = false;
    const warnings = [];

    const rawPages = Array.isArray(pageTexts) ? pageTexts : [String(pageTexts || "")];

    for (let idx = 0; idx < rawPages.length; idx += 1) {
      const cleaned = String(rawPages[idx] || "").replace(/\r\n/g, "\n").trim();
      if (!cleaned) continue;

      if (totalChars + cleaned.length > maxCharacters) {
        const remaining = Math.max(0, maxCharacters - totalChars);
        if (remaining > 0) {
          pages.push({
            pageNumber: idx + 1,
            text: cleaned.slice(0, remaining),
          });
          totalChars += remaining;
        }
        isTruncated = true;
        warnings.push(
          `Extracted text was truncated at ${maxCharacters} characters (page ${idx + 1} of ${totalPages}).`
        );
        break;
      }

      pages.push({
        pageNumber: idx + 1,
        text: cleaned,
      });
      totalChars += cleaned.length;
    }

    if (pages.length === 0 || totalChars < 10) {
      throw new AppError(
        ERROR_CODES.SCANNED_PDF_UNSUPPORTED,
        "This PDF appears to contain scanned images without extractable text. NovaChat cannot perform OCR on scanned PDFs.",
        { status: 422, retryable: false }
      );
    }

    if (pages.length < totalPages && !isTruncated) {
      warnings.push(
        `${totalPages - pages.length} of ${totalPages} PDF pages contained no extractable text.`
      );
    }

    return {
      parserType: "pdf",
      pageCount: totalPages,
      metadata: {
        title: metaResult?.info?.Title || null,
        author: metaResult?.info?.Author || null,
      },
      segments: pages.map((p) => ({
        text: p.text,
        pageStart: p.pageNumber,
        pageEnd: p.pageNumber,
        sectionTitle: `Page ${p.pageNumber}`,
        lineStart: null,
        lineEnd: null,
      })),
      extractedCharacterCount: totalChars,
      isTruncated,
      warnings,
      csvSummary: null,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Failed to extract text from PDF document.",
      { status: 422, retryable: false, cause: error }
    );
  } finally {
    if (pdf && typeof pdf.destroy === "function") {
      await pdf.destroy().catch(() => {});
    }
  }
}

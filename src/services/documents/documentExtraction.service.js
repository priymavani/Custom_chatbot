import "server-only";
import { getAttachmentConfig, SUPPORTED_FILE_FORMATS } from "@/config/attachment.config";
import { parseCsvBuffer } from "@/services/documents/parsers/csv.parser";
import { parseDocxBuffer } from "@/services/documents/parsers/docx.parser";
import { parseJsonBuffer } from "@/services/documents/parsers/json.parser";
import { parsePdfBuffer } from "@/services/documents/parsers/pdf.parser";
import { parseTextBuffer } from "@/services/documents/parsers/text.parser";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";

export async function extractDocumentText(
  buffer,
  {
    extension,
    config = getAttachmentConfig(),
    signal,
  } = {}
) {
  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Document processing cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  const ext = String(extension || "").toLowerCase();
  const format = SUPPORTED_FILE_FORMATS[ext];
  if (!format) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      `No extractor implemented for .${ext}.`,
      { status: 400, retryable: false }
    );
  }

  const timeoutMs = config.documentProcessingTimeoutMs || 30000;
  let timer = null;
  let timedOut = false;

  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(
        new AppError(
          ERROR_CODES.DOCUMENT_TIMEOUT,
          "Document text extraction timed out.",
          { status: 504, retryable: true }
        )
      );
    }, timeoutMs);
  });

  const abortPromise = signal
    ? new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () =>
            reject(
              new AppError(ERROR_CODES.REQUEST_ABORTED, "Document processing cancelled.", {
                status: 499,
                retryable: false,
              })
            ),
          { once: true }
        );
      })
    : null;

  const work = (async () => {
    const maxCharacters = config.maxExtractedCharacters || 500000;
    switch (format.parserType) {
      case "pdf":
        return parsePdfBuffer(buffer, {
          maxPages: config.documentMaxPages || 150,
          maxCharacters,
        });
      case "docx":
        return parseDocxBuffer(buffer, { maxCharacters });
      case "csv":
        return parseCsvBuffer(buffer, { maxCharacters });
      case "json":
        return parseJsonBuffer(buffer, { maxCharacters });
      case "text":
      default:
        return parseTextBuffer(buffer, { extension: ext, maxCharacters });
    }
  })();

  try {
    const racers = [work, timeoutPromise];
    if (abortPromise) racers.push(abortPromise);
    return await Promise.race(racers);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (timedOut) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_TIMEOUT,
        "Document text extraction timed out.",
        { status: 504, retryable: true }
      );
    }
    if (signal?.aborted || isAbortError(error)) {
      throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Document processing cancelled.", {
        status: 499,
        retryable: false,
      });
    }
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Document text extraction failed.",
      { status: 422, retryable: false, cause: error }
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

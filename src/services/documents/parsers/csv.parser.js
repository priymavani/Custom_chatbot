import "server-only";
import { parse } from "csv-parse/sync";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const MAX_CSV_ROWS = 5000;
const MAX_CSV_COLUMNS = 100;
const ROWS_PER_SEGMENT = 50;

export async function parseCsvBuffer(
  buffer,
  { maxCharacters = 500000 } = {}
) {
  try {
    const rawText = buffer.toString("utf8");
    const records = parse(rawText, {
      bom: true,
      columns: false,
      skip_empty_lines: true,
      relax_column_count: true,
      to_line: MAX_CSV_ROWS + 2,
    });

    if (!Array.isArray(records) || records.length === 0) {
      throw new AppError(
        ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
        "CSV file contains no rows.",
        { status: 422, retryable: false }
      );
    }

    const headerRow = records[0].slice(0, MAX_CSV_COLUMNS).map((h, i) => {
      const clean = String(h || "").trim();
      return clean || `column_${i + 1}`;
    });
    const colCount = headerRow.length;

    const allDataRows = records.slice(1);
    const hasMoreRows = allDataRows.length > MAX_CSV_ROWS;
    const dataRows = allDataRows.slice(0, MAX_CSV_ROWS);

    // Deterministic server-side numeric & non-empty statistics across all parsed rows
    const columnStats = headerRow.map((name, colIdx) => {
      let nonEmptyCount = 0;
      let numericCount = 0;
      let sum = 0;
      let min = Infinity;
      let max = -Infinity;

      for (const row of dataRows) {
        const val = row?.[colIdx];
        if (val === undefined || val === null) continue;
        const str = String(val).trim();
        if (!str) continue;
        nonEmptyCount += 1;
        const num = Number(str.replace(/,/g, ""));
        if (Number.isFinite(num) && /^-?[\d,]+(\.\d+)?$/.test(str)) {
          numericCount += 1;
          sum += num;
          if (num < min) min = num;
          if (num > max) max = num;
        }
      }

      if (numericCount > 0) {
        return {
          column: name,
          nonEmptyCount,
          numericCount,
          sum: Number(sum.toFixed(6)),
          min,
          max,
          mean: Number((sum / numericCount).toFixed(6)),
        };
      }

      return {
        column: name,
        nonEmptyCount,
        numericCount: 0,
      };
    });

    const warnings = [];
    if (hasMoreRows) {
      warnings.push(
        `CSV processing capped at ${MAX_CSV_ROWS} data rows; additional rows were not indexed.`
      );
    }
    if (records[0].length > MAX_CSV_COLUMNS) {
      warnings.push(`CSV processing capped at ${MAX_CSV_COLUMNS} columns.`);
    }

    const csvSummary = {
      columns: headerRow,
      columnCount: colCount,
      rowCount: dataRows.length,
      truncatedRows: hasMoreRows,
      numericStats: columnStats.filter((c) => c.numericCount > 0),
    };

    const summaryLines = [
      `CSV Columns (${colCount}): ${headerRow.join(", ")}`,
      `Parsed Data Rows: ${dataRows.length}${hasMoreRows ? "+" : ""}`,
    ];
    if (csvSummary.numericStats.length > 0) {
      summaryLines.push(
        "Server-Verified Column Aggregates: " +
          csvSummary.numericStats
            .map(
              (s) =>
                `${s.column} [count=${s.numericCount}, sum=${s.sum}, min=${s.min}, max=${s.max}, mean=${s.mean}]`
            )
            .join("; ")
      );
    }

    const segments = [
      {
        text: summaryLines.join("\n"),
        pageStart: null,
        pageEnd: null,
        sectionTitle: "CSV Schema & Verified Statistics",
        lineStart: 1,
        lineEnd: 1,
      },
    ];

    let totalChars = segments[0].text.length;
    let isTruncated = hasMoreRows;

    for (let start = 0; start < dataRows.length; start += ROWS_PER_SEGMENT) {
      const slice = dataRows.slice(start, start + ROWS_PER_SEGMENT);
      const formattedRows = slice.map((row, offset) => {
        const rowNumber = start + offset + 2; // 1-indexed file line (header = line 1)
        const pairs = headerRow.map((col, idx) => `${col}=${String(row?.[idx] ?? "").trim()}`);
        return `Row ${rowNumber - 1}: ${pairs.join(" | ")}`;
      });

      const blockText = formattedRows.join("\n");
      if (totalChars + blockText.length > maxCharacters) {
        const remaining = Math.max(0, maxCharacters - totalChars);
        if (remaining > 0) {
          segments.push({
            text: blockText.slice(0, remaining),
            pageStart: null,
            pageEnd: null,
            sectionTitle: `Rows ${start + 1}-${start + slice.length}`,
            lineStart: start + 2,
            lineEnd: start + slice.length + 1,
          });
          totalChars += remaining;
        }
        isTruncated = true;
        warnings.push(`Extracted CSV text truncated at ${maxCharacters} characters.`);
        break;
      }

      segments.push({
        text: blockText,
        pageStart: null,
        pageEnd: null,
        sectionTitle: `Rows ${start + 1}-${start + slice.length}`,
        lineStart: start + 2,
        lineEnd: start + slice.length + 1,
      });
      totalChars += blockText.length;
    }

    return {
      parserType: "csv",
      pageCount: null,
      metadata: {},
      segments,
      extractedCharacterCount: totalChars,
      isTruncated,
      warnings,
      csvSummary,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Failed to parse CSV spreadsheet.",
      { status: 422, retryable: false, cause: error }
    );
  }
}

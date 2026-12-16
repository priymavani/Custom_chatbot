"use client";

import { useState } from "react";
import { AlertCircle, ChevronDown, ChevronUp, Download, FileText } from "lucide-react";

function formatLocation(doc) {
  const parts = [];
  if (doc.pageStart) {
    parts.push(
      doc.pageEnd && doc.pageEnd !== doc.pageStart
        ? `Pages ${doc.pageStart}-${doc.pageEnd}`
        : `Page ${doc.pageStart}`
    );
  }
  if (doc.lineStart) {
    parts.push(
      doc.lineEnd && doc.lineEnd !== doc.lineStart
        ? `Lines ${doc.lineStart}-${doc.lineEnd}`
        : `Line ${doc.lineStart}`
    );
  }
  if (doc.sectionTitle) {
    parts.push(doc.sectionTitle);
  }
  return parts.join(" · ");
}

export function DocumentSourcesPanel({ documentSources = [] }) {
  const safeDocs = Array.isArray(documentSources)
    ? documentSources.filter((d) => d && typeof d === "object")
    : [];
  const [expanded, setExpanded] = useState(false);

  if (safeDocs.length === 0) return null;

  const visibleDocs = expanded ? safeDocs : safeDocs.slice(0, 4);

  return (
    <div className="mt-3 rounded-lg border border-border/80 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Document Sources ({safeDocs.length})</span>
        </div>

        {safeDocs.length > 4 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <span>{expanded ? "Show fewer" : `Show all (${safeDocs.length})`}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleDocs.map((doc, idx) => {
          const location = formatLocation(doc);
          const hasValidId =
            doc.attachmentId && /^[a-fA-F0-9]{24}$/.test(String(doc.attachmentId));
          const href = hasValidId ? `/api/attachments/${doc.attachmentId}/download` : null;

          return (
            <div
              key={`${doc.id || "D"}-${doc.attachmentId || idx}-${idx}`}
              className="flex flex-col justify-between gap-1 rounded-md border border-border/70 bg-background px-3 py-2 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex shrink-0 items-center rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                      {doc.id || `D${idx + 1}`}
                    </span>
                    <span className="truncate text-xs font-medium text-foreground">
                      {doc.fileName || "Document"}
                    </span>
                  </div>
                  {location && (
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">
                      {location}
                    </p>
                  )}
                  {doc.isTruncated && (
                    <p className="mt-1 flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Partially indexed (size/page cap reached)</span>
                    </p>
                  )}
                </div>

                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Download ${doc.fileName || "document"}`}
                    title="Open / Download source document"
                    className="mt-0.5 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="text-[10px] text-muted-foreground">Unavailable</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

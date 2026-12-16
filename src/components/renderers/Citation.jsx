"use client";

import { ExternalLink, FileText } from "lucide-react";

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:"]);

export function sanitizeExternalUrl(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const parsed = new URL(url.trim());
    return SAFE_URL_PROTOCOLS.has(parsed.protocol) ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function CitationBadge({ source, label }) {
  if (!source) return null;
  const safeHref = sanitizeExternalUrl(source.url);
  if (!safeHref) return null;

  const badgeText = label || source.id || "S";
  const tooltip = source.domain
    ? `${source.title || source.domain} (${source.domain})`
    : source.title || safeHref;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={tooltip}
      aria-label={`Source ${badgeText}: ${source.title || source.domain || "External link"}`}
      className="mx-0.5 inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 align-baseline text-[11px] font-medium text-foreground no-underline transition-colors hover:bg-muted-foreground/20 focus:outline-none focus:ring-2 focus:ring-ring/50"
    >
      <span>{badgeText}</span>
      <ExternalLink className="h-2.5 w-2.5 text-muted-foreground" aria-hidden="true" />
    </a>
  );
}

export function DocumentCitationBadge({ docSource, label }) {
  if (!docSource) return null;
  const badgeText = label || docSource.id || "D";
  const locationParts = [];
  if (docSource.pageStart) {
    locationParts.push(
      docSource.pageEnd && docSource.pageEnd !== docSource.pageStart
        ? `pp. ${docSource.pageStart}-${docSource.pageEnd}`
        : `p. ${docSource.pageStart}`
    );
  }
  if (docSource.lineStart) {
    locationParts.push(
      docSource.lineEnd && docSource.lineEnd !== docSource.lineStart
        ? `lines ${docSource.lineStart}-${docSource.lineEnd}`
        : `line ${docSource.lineStart}`
    );
  }
  if (docSource.sectionTitle) {
    locationParts.push(docSource.sectionTitle);
  }
  const locationStr = locationParts.length > 0 ? ` (${locationParts.join(", ")})` : "";
  const tooltip = `${docSource.fileName || "Document"}${locationStr}`;

  const downloadHref =
    docSource.attachmentId && /^[a-fA-F0-9]{24}$/.test(String(docSource.attachmentId))
      ? `/api/attachments/${docSource.attachmentId}/download`
      : null;

  if (!downloadHref) {
    return (
      <span
        title={`${tooltip} — source file unavailable`}
        className="mx-0.5 inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 align-baseline text-[11px] font-medium text-muted-foreground"
      >
        <FileText className="h-2.5 w-2.5" aria-hidden="true" />
        <span>{badgeText}</span>
      </span>
    );
  }

  return (
    <a
      href={downloadHref}
      target="_blank"
      rel="noopener noreferrer"
      title={tooltip}
      aria-label={`Document source ${badgeText}: ${tooltip}`}
      className="mx-0.5 inline-flex items-center gap-0.5 rounded border border-border/70 bg-secondary/70 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-foreground no-underline transition-colors hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring/50"
    >
      <FileText className="h-2.5 w-2.5 text-muted-foreground" aria-hidden="true" />
      <span>{badgeText}</span>
    </a>
  );
}

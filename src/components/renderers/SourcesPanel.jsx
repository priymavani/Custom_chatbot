"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, Globe } from "lucide-react";
import { sanitizeExternalUrl } from "@/components/renderers/Citation";

function normalizeSourceItem(source, idx) {
  if (!source || typeof source !== "object") return null;
  const safeUrl = sanitizeExternalUrl(source.url);
  if (!safeUrl) return null;

  let domain = source.domain || "";
  if (!domain) {
    try {
      domain = new URL(safeUrl).hostname.replace(/^www\./i, "");
    } catch {
      domain = "";
    }
  }

  return {
    id: source.id || `S${idx + 1}`,
    title: String(source.title || domain || safeUrl).trim(),
    url: safeUrl,
    domain,
    snippet: source.snippet ? String(source.snippet).trim() : "",
  };
}

export function SourcesPanel({ sources = [] }) {
  const safeSources = Array.isArray(sources)
    ? sources.map(normalizeSourceItem).filter(Boolean)
    : [];
  const [expanded, setExpanded] = useState(false);

  if (safeSources.length === 0) {
    return null;
  }

  const visibleSources = expanded ? safeSources : safeSources.slice(0, 4);

  return (
    <div className="mt-3 rounded-lg border border-border/80 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Globe className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Sources ({safeSources.length})</span>
        </div>

        {safeSources.length > 4 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <span>{expanded ? "Show fewer" : `Show all (${safeSources.length})`}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleSources.map((source) => (
          <a
            key={source.id}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="group flex flex-col justify-between gap-1 rounded-md border border-border/70 bg-background px-3 py-2 text-left transition-colors hover:border-foreground/30 hover:bg-muted/30"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex shrink-0 items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                    {source.id}
                  </span>
                  <span className="truncate text-xs font-medium text-foreground">
                    {source.title}
                  </span>
                </div>
                {source.snippet && (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                    {source.snippet}
                  </p>
                )}
              </div>
              <ExternalLink
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                aria-hidden="true"
              />
            </div>

            {source.domain && (
              <span className="truncate text-[10px] text-muted-foreground">
                {source.domain}
              </span>
            )}
          </a>
        ))}
      </div>
    </div>
  );
}

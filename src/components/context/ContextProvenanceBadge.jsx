"use client";

import { History } from "lucide-react";

export function ContextProvenanceBadge({
  provenance = [],
  onSelectConversation = null,
}) {
  if (!Array.isArray(provenance)) return null;

  const historicalRefs = provenance.filter(
    (p) => p?.type === "historical_conversation" && p.label
  );
  if (historicalRefs.length === 0) return null;

  const first = historicalRefs[0];
  const titleText =
    historicalRefs.length > 1
      ? `From your conversations: ${first.label} (+${historicalRefs.length - 1})`
      : `From your conversation: ${first.label}`;

  if (first.conversationId && typeof onSelectConversation === "function") {
    return (
      <button
        type="button"
        onClick={() => onSelectConversation(first.conversationId)}
        title="Referenced past conversation context. Click to open conversation."
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
      >
        <History className="h-3 w-3 shrink-0 text-foreground" aria-hidden="true" />
        <span className="max-w-[220px] truncate">{titleText}</span>
      </button>
    );
  }

  return (
    <span
      title="Referenced past conversation context."
      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
    >
      <History className="h-3 w-3 shrink-0 text-foreground" aria-hidden="true" />
      <span className="max-w-[220px] truncate">{titleText}</span>
    </span>
  );
}

"use client";

import { Brain } from "lucide-react";

function formatMemoryNoticeLabel(notice) {
  if (!notice) return "";
  if (notice.type === "saved") return "Saved to memory";
  if (notice.type === "updated") return "Updated saved memory";
  if (notice.type === "deleted") return "Removed saved memory";
  if (notice.type === "used") {
    return notice.count > 1
      ? `Used ${notice.count} saved memories`
      : "Used saved memory";
  }
  return "";
}

export function MemoryIndicator({ notices = [], onOpenManager = null }) {
  if (!Array.isArray(notices) || notices.length === 0) {
    return null;
  }

  // Prioritize mutation badges over passive "used" badge, or show compact list
  const ordered = [...notices].sort((a, b) => {
    const rank = { saved: 0, updated: 1, deleted: 2, used: 3 };
    return (rank[a.type] ?? 4) - (rank[b.type] ?? 4);
  });

  const primary = ordered[0];
  const label = formatMemoryNoticeLabel(primary);
  if (!label) return null;

  const title =
    primary.type === "used"
      ? "Relevant saved memory context was supplied for this response."
      : primary.description || label;

  const content = (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      <Brain className="h-3 w-3 shrink-0 text-foreground" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );

  if (typeof onOpenManager === "function") {
    return (
      <button
        type="button"
        onClick={onOpenManager}
        title={`${title} Click to manage memories.`}
        className="inline-flex transition-opacity hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-ring/40 rounded-full"
      >
        {content}
      </button>
    );
  }

  return (
    <div title={title} className="inline-flex">
      {content}
    </div>
  );
}

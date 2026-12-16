"use client";

import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const CATEGORY_BADGES = {
  identity: "Identity",
  preferences: "Preferences",
  education: "Education",
  skills: "Skills",
  projects: "Projects",
  goals: "Goals",
  custom_instructions: "Instructions",
  other: "Other",
};

function formatDateLabel(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function MemoryItem({ memory, isDeleting = false, onEdit, onDelete }) {
  const categoryLabel = CATEGORY_BADGES[memory.category] || memory.category;

  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
            {categoryLabel}
          </span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {memory.key}
          </span>
        </div>

        <p className="text-sm font-medium leading-snug text-foreground">
          {memory.description || memory.value}
        </p>

        {memory.description && memory.value && memory.description !== memory.value && (
          <p className="text-xs text-muted-foreground">Value: {memory.value}</p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-muted-foreground">
          {memory.createdAt && <span>Created {formatDateLabel(memory.createdAt)}</span>}
          {memory.updatedAt && memory.updatedAt !== memory.createdAt && (
            <span>Updated {formatDateLabel(memory.updatedAt)}</span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={() => onEdit?.(memory)}
          disabled={isDeleting}
          aria-label={`Edit memory ${memory.key}`}
          title="Edit memory"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={() => onDelete?.(memory.id)}
          disabled={isDeleting}
          aria-label={`Delete memory ${memory.key}`}
          title="Delete memory"
          className="h-7 w-7 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

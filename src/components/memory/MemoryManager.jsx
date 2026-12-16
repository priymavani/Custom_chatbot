"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Brain, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { AddMemoryDialog } from "@/components/memory/AddMemoryDialog";
import { MemoryItem } from "@/components/memory/MemoryItem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const FILTER_CATEGORIES = [
  { value: "all", label: "All categories" },
  { value: "identity", label: "Identity" },
  { value: "preferences", label: "Preferences" },
  { value: "education", label: "Education" },
  { value: "skills", label: "Skills" },
  { value: "projects", label: "Projects" },
  { value: "goals", label: "Goals" },
  { value: "custom_instructions", label: "Custom Instructions" },
  { value: "other", label: "Other" },
];

export function MemoryManager({ open, onOpenChange, onCountChange }) {
  const [memories, setMemories] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, hasMore: false, total: 0 });
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMemory, setEditingMemory] = useState(null);

  const loadMemories = useCallback(
    async ({ page = 1, append = false, cat = category, q = search } = {}) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "20",
          category: cat,
          status: "active",
        });
        if (q.trim()) {
          params.set("search", q.trim());
        }

        const res = await fetch(`/api/memories?${params.toString()}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(json?.error?.message || "Unable to load saved memories.");
          return;
        }

        setMemories((prev) =>
          append ? [...prev, ...(json.memories || [])] : json.memories || []
        );
        setActiveCount(json.activeCount ?? 0);
        setPagination(json.pagination || { page: 1, hasMore: false, total: 0 });
        onCountChange?.(json.activeCount ?? 0);
      } catch {
        setError("Network error while loading saved memories.");
      } finally {
        setLoading(false);
      }
    },
    [category, onCountChange, search]
  );

  useEffect(() => {
    if (open) {
      setConfirmClearAll(false);
      loadMemories({ page: 1, append: false, cat: category, q: search });
    }
  }, [open, category, search, loadMemories]);

  const handleDelete = async (memoryId) => {
    setDeletingId(memoryId);
    setError(null);
    try {
      const res = await fetch(`/api/memories/${memoryId}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to delete memory.");
        return;
      }

      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
      setActiveCount((c) => {
        const next = Math.max(0, c - 1);
        onCountChange?.(next);
        return next;
      });
    } catch {
      setError("Network error while deleting memory.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    setError(null);
    try {
      const res = await fetch("/api/memories", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to delete all memories.");
        return;
      }

      setMemories([]);
      setActiveCount(0);
      setPagination({ page: 1, hasMore: false, total: 0 });
      setConfirmClearAll(false);
      onCountChange?.(0);
    } catch {
      setError("Network error while deleting all memories.");
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-6">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-foreground" aria-hidden="true" />
                <DialogTitle>Saved Memories ({activeCount})</DialogTitle>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingMemory(null);
                  setDialogOpen(true);
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add memory</span>
              </Button>
            </div>
            <DialogDescription>
              NovaChat uses these saved facts across conversations. Deleting a memory stops it from being retrieved in future chats without deleting past chat transcripts.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search memories..."
                aria-label="Search memories"
                className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter memories by category"
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {FILTER_CATEGORIES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="min-h-[180px] flex-1 space-y-2.5 overflow-y-auto pr-1">
            {loading && memories.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                <span>Loading saved memories...</span>
              </div>
            ) : memories.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                No saved memories match this filter.
              </div>
            ) : (
              memories.map((memory) => (
                <MemoryItem
                  key={memory.id}
                  memory={memory}
                  isDeleting={deletingId === memory.id}
                  onEdit={(item) => {
                    setEditingMemory(item);
                    setDialogOpen(true);
                  }}
                  onDelete={handleDelete}
                />
              ))
            )}

            {pagination.hasMore && (
              <div className="pt-1 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() =>
                    loadMemories({
                      page: (pagination.page || 1) + 1,
                      append: true,
                    })
                  }
                >
                  {loading ? "Loading..." : "Load more"}
                </Button>
              </div>
            )}
          </div>

          {activeCount > 0 && (
            <div className="border-t border-border pt-3">
              {confirmClearAll ? (
                <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-xs text-destructive">
                    Permanently delete all {activeCount} saved memories? This cannot be undone.
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={clearingAll}
                      onClick={() => setConfirmClearAll(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={clearingAll}
                      onClick={handleClearAll}
                    >
                      {clearingAll ? "Deleting..." : "Confirm delete all"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmClearAll(true)}
                    className="gap-1.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete All Memories</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AddMemoryDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialMemory={editingMemory}
        onSaved={() => {
          loadMemories({ page: 1, append: false });
        }}
      />
    </>
  );
}

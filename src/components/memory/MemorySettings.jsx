"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Brain, Loader2, Trash2 } from "lucide-react";
import { MemoryManager } from "@/components/memory/MemoryManager";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MemorySettings({ open = false }) {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [updatingKey, setUpdatingKey] = useState(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [clearingIndexes, setClearingIndexes] = useState(false);
  const [indexNotice, setIndexNotice] = useState(null);
  const [error, setError] = useState(null);

  const loadSettings = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/memories/settings", { signal });
      const json = await res.json().catch(() => ({}));
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(json?.error?.message || "Unable to load memory settings.");
        return;
      }
      setSettings(json.settings || null);
    } catch (err) {
      if (err?.name === "AbortError" || signal?.aborted) return;
      setError("Network error while loading memory settings.");
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setConfirmClearAll(false);
    loadSettings(controller.signal);
    return () => controller.abort();
  }, [open, loadSettings]);

  const toggleSetting = async (field, nextValue) => {
    setUpdatingKey(field);
    setError(null);
    try {
      const res = await fetch("/api/memories/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to update memory settings.");
        return;
      }
      setSettings(json.settings);
    } catch {
      setError("Network error while updating memory settings.");
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleDeleteAll = async () => {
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
      setConfirmClearAll(false);
      setSettings((prev) =>
        prev ? { ...prev, activeCount: 0, totalCount: 0 } : prev
      );
    } catch {
      setError("Network error while clearing memories.");
    } finally {
      setClearingAll(false);
    }
  };

  const handleClearIndexes = async () => {
    setClearingIndexes(true);
    setError(null);
    setIndexNotice(null);
    try {
      const res = await fetch("/api/context/indexes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to clear historical indexes.");
        return;
      }
      setIndexNotice(`Cleared ${json.deletedChunks ?? 0} indexed history chunk(s).`);
    } catch {
      setError("Network error while clearing historical indexes.");
    } finally {
      setClearingIndexes(false);
    }
  };

  const memoryEnabled = settings?.memoryEnabled !== false;
  const autoEnabled = settings?.automaticMemoryEnabled !== false;
  const crossChatEnabled = Boolean(settings?.crossChatHistoryEnabled);

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-foreground" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Personalization & Memory
          </span>
        </div>
        {settings && (
          <span className="text-xs text-muted-foreground">
            {settings.activeCount ?? 0} / {settings.maxItemsPerUser ?? 100} saved
          </span>
        )}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        NovaChat can remember useful information across conversations to personalize your responses. Disabling saved memory does not delete existing memories.
      </p>

      {loading && !settings ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Loading personalization settings...</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2">
            <div>
              <div className="text-sm font-medium text-foreground">Saved Memory</div>
              <div className="text-xs text-muted-foreground">
                Use saved facts across separate conversations
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Enable Saved Memory"
              checked={memoryEnabled}
              disabled={updatingKey === "memoryEnabled"}
              onChange={(e) => toggleSetting("memoryEnabled", e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
          </label>

          <label
            className={cn(
              "flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2",
              !memoryEnabled && "opacity-60"
            )}
          >
            <div>
              <div className="text-sm font-medium text-foreground">
                Automatic Memory Extraction
              </div>
              <div className="text-xs text-muted-foreground">
                Automatically save durable facts from your messages
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Enable Automatic Memory Extraction"
              checked={autoEnabled}
              disabled={!memoryEnabled || updatingKey === "automaticMemoryEnabled"}
              onChange={(e) =>
                toggleSetting("automaticMemoryEnabled", e.target.checked)
              }
              className="h-4 w-4 rounded border-border accent-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-2">
            <div>
              <div className="text-sm font-medium text-foreground">
                Reference Past Chats
              </div>
              <div className="text-xs text-muted-foreground">
                Search earlier non-temporary conversations when relevant (opt-in)
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Enable Reference Past Chats"
              checked={crossChatEnabled}
              disabled={updatingKey === "crossChatHistoryEnabled"}
              onChange={(e) =>
                toggleSetting("crossChatHistoryEnabled", e.target.checked)
              }
              className="h-4 w-4 rounded border-border accent-primary"
            />
          </label>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setManagerOpen(true)}
            className="h-8 text-xs"
          >
            Manage Memories
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={clearingIndexes}
            onClick={handleClearIndexes}
            className="h-8 text-xs"
          >
            {clearingIndexes ? "Clearing..." : "Clear History Indexes"}
          </Button>
        </div>

        {(settings?.activeCount ?? 0) > 0 && !confirmClearAll && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setConfirmClearAll(true)}
            className="h-8 gap-1.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete All Memories</span>
          </Button>
        )}
      </div>

      {confirmClearAll && (
        <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span>Delete all saved memories permanently?</span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={clearingAll}
              onClick={() => setConfirmClearAll(false)}
              className="h-7 px-2 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={clearingAll}
              onClick={handleDeleteAll}
              className="h-7 px-2 text-xs"
            >
              {clearingAll ? "Deleting..." : "Confirm"}
            </Button>
          </div>
        </div>
      )}

      {indexNotice && (
        <p className="text-[11px] text-muted-foreground">{indexNotice}</p>
      )}

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Temporary Chat runs without retrieving or saving persistent memories and is excluded from your saved chat history (short-lived server records expire automatically).
      </p>

      <MemoryManager
        open={managerOpen}
        onOpenChange={setManagerOpen}
        onCountChange={(count) =>
          setSettings((prev) => (prev ? { ...prev, activeCount: count } : prev))
        }
      />
    </div>
  );
}

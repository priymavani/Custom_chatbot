"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { ContextBreakdown } from "@/components/inspector/ContextBreakdown";
import { ExecutionTimeline } from "@/components/inspector/ExecutionTimeline";
import { RetrievalDetails } from "@/components/inspector/RetrievalDetails";
import { TokenUsage } from "@/components/inspector/TokenUsage";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function AIInspector({ open, onOpenChange, initialTrace = null }) {
  const [traces, setTraces] = useState([]);
  const [selectedTrace, setSelectedTrace] = useState(initialTrace);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadTraces = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/inspector/requests?limit=15", { signal });
      const json = await res.json().catch(() => ({}));
      if (signal?.aborted) return;
      if (!res.ok) {
        setError(json?.error?.message || "Unable to load execution telemetry.");
        return;
      }
      const list = json.traces || [];
      setTraces(list);
      setSelectedTrace((prev) => prev || list[0] || null);
    } catch (err) {
      if (err?.name === "AbortError" || signal?.aborted) return;
      setError("Network error while loading telemetry.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialTrace) {
      setSelectedTrace(initialTrace);
    }
  }, [initialTrace]);

  useEffect(() => {
    if (!open) return undefined;
    if (initialTrace) {
      setSelectedTrace(initialTrace);
    }
    const controller = new AbortController();
    loadTraces(controller.signal);
    return () => controller.abort();
  }, [open, initialTrace, loadTraces]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-foreground" aria-hidden="true" />
              <DialogTitle>AI Execution Inspector</DialogTitle>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => loadTraces()}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              <span>Refresh</span>
            </Button>
          </div>
          <DialogDescription>
            Application telemetry: context budgets, retrieval modes, tool latencies, and token counts. Private prompts and hidden reasoning are excluded.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid min-h-[260px] flex-1 grid-cols-1 gap-4 overflow-hidden md:grid-cols-[220px_1fr]">
          <div className="space-y-1.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-2">
            <div className="px-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Recent Requests
            </div>
            {loading && traces.length === 0 ? (
              <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading traces...</span>
              </div>
            ) : traces.length === 0 && !selectedTrace ? (
              <div className="p-3 text-xs text-muted-foreground">
                No execution traces recorded yet.
              </div>
            ) : (
              (traces.length > 0 ? traces : selectedTrace ? [selectedTrace] : []).map(
                (tr) => {
                  const isActive = selectedTrace?.requestId === tr.requestId;
                  return (
                    <button
                      key={tr.requestId}
                      type="button"
                      onClick={() => setSelectedTrace(tr)}
                      className={cn(
                        "w-full rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                        isActive
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-mono font-medium">
                          {tr.requestId.slice(0, 14)}
                        </span>
                        <span className="text-[10px] uppercase">{tr.status}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {tr.tokens?.actualTotalTokens ?? "—"} tok ·{" "}
                        {tr.timings?.totalMs ?? "—"} ms
                      </div>
                    </button>
                  );
                }
              )
            )}
          </div>

          <div className="space-y-5 overflow-y-auto rounded-lg border border-border bg-background p-4">
            {selectedTrace ? (
              <>
                <TokenUsage tokens={selectedTrace.tokens} />
                <ContextBreakdown breakdown={selectedTrace.contextBreakdown} />
                <RetrievalDetails
                  retrieval={selectedTrace.retrieval}
                  provenance={selectedTrace.provenance}
                />
                <ExecutionTimeline
                  timings={selectedTrace.timings}
                  tools={selectedTrace.tools}
                />
              </>
            ) : (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Select a request trace to inspect execution telemetry.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { Database } from "lucide-react";

export function RetrievalDetails({ retrieval = {}, provenance = [] }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Database className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Retrieval & Provenance</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
          <div className="text-[11px] text-muted-foreground">Mode</div>
          <div className="font-mono font-medium text-foreground">
            {retrieval.mode || "hybrid"}
          </div>
        </div>
        <div className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
          <div className="text-[11px] text-muted-foreground">Memories</div>
          <div className="font-mono font-medium text-foreground">
            {retrieval.memoryCount ?? 0}
          </div>
        </div>
        <div className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
          <div className="text-[11px] text-muted-foreground">History chunks</div>
          <div className="font-mono font-medium text-foreground">
            {retrieval.historicalChunkCount ?? 0}
          </div>
        </div>
        <div className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
          <div className="text-[11px] text-muted-foreground">Summary</div>
          <div className="font-mono font-medium text-foreground">
            {retrieval.summaryUsed ? "Active" : "None"}
          </div>
        </div>
      </div>

      {Array.isArray(provenance) && provenance.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {provenance.map((p, idx) => (
            <span
              key={`${p.type}-${idx}`}
              className="rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {p.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

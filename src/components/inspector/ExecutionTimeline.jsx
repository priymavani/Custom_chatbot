"use client";

import { Clock, Wrench } from "lucide-react";

function formatMs(val) {
  if (val === null || val === undefined) return "—";
  if (val < 1000) return `${val} ms`;
  return `${(val / 1000).toFixed(2)} s`;
}

export function ExecutionTimeline({ timings = {}, tools = [] }) {
  const stages = [
    { label: "Total duration", value: formatMs(timings.totalMs) },
    { label: "Context build", value: formatMs(timings.contextBuildMs) },
    { label: "Memory retrieval", value: formatMs(timings.memoryRetrievalMs) },
    { label: "History retrieval", value: formatMs(timings.historicalRetrievalMs) },
    { label: "Time to first token", value: formatMs(timings.firstTokenMs) },
    { label: "Generation stream", value: formatMs(timings.generationMs) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Execution Timings</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        {stages.map((st) => (
          <div
            key={st.label}
            className="flex items-center justify-between rounded-md border border-border bg-muted/20 px-2.5 py-1.5"
          >
            <span className="text-muted-foreground">{st.label}</span>
            <span className="font-mono font-medium text-foreground">{st.value}</span>
          </div>
        ))}
      </div>

      {Array.isArray(tools) && tools.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tools Executed ({tools.length})</span>
          </div>
          <div className="space-y-1">
            {tools.map((tool, idx) => (
              <div
                key={`${tool.name}-${idx}`}
                className="flex items-center justify-between rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono font-medium text-foreground">{tool.name}</span>
                  {tool.cacheHit && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      cache hit
                    </span>
                  )}
                </div>
                <span className="font-mono text-muted-foreground">
                  {tool.status} · {formatMs(tool.durationMs)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

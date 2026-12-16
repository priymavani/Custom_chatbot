"use client";

export function ContextBreakdown({ breakdown = {} }) {
  const rows = [
    { label: "System instructions", value: breakdown.systemTokens || 0 },
    { label: "Saved memories", value: breakdown.memoryTokens || 0 },
    { label: "Rolling summary", value: breakdown.summaryTokens || 0 },
    { label: "Recent turns", value: breakdown.recentHistoryTokens || 0 },
    { label: "Past chat excerpts", value: breakdown.retrievedHistoryTokens || 0 },
    { label: "Tool calls & results", value: breakdown.toolTokens || 0 },
  ];

  const maxVal = Math.max(1, ...rows.map((r) => r.value));

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Estimated Context Allocation
      </h4>
      <div className="space-y-1.5">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{row.label}</span>
              <span className="font-mono text-foreground">{row.value} tok</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground/70"
                style={{ width: `${Math.min(100, Math.round((row.value / maxVal) * 100))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

import { Cpu } from "lucide-react";

function formatTok(val) {
  return val === null || val === undefined ? "—" : String(val);
}

export function TokenUsage({ tokens = {} }) {
  const items = [
    { label: "Estimated input", value: formatTok(tokens.estimatedInputTokens) },
    { label: "Actual input", value: formatTok(tokens.actualInputTokens) },
    { label: "Actual output", value: formatTok(tokens.actualOutputTokens) },
    { label: "Actual total", value: formatTok(tokens.actualTotalTokens) },
    { label: "Auxiliary (summary)", value: formatTok(tokens.auxiliaryTokens) },
  ];

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Token Usage</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5"
          >
            <div className="text-[11px] text-muted-foreground">{item.label}</div>
            <div className="font-mono text-sm font-semibold text-foreground">
              {item.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

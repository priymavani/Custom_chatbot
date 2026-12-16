"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

export default function AdminUsagePage() {
  const [data, setData] = useState(null);
  const [operation, setOperation] = useState("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const res = await fetch(`/api/admin/usage?operation=${encodeURIComponent(operation)}`);
      const json = await res.json().catch(() => ({}));
      if (active) {
        setData(json);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [operation]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Resource &amp; Token Usage</h1>
          <p className="text-xs text-muted-foreground">
            Per-operation token accounting across chat turns, summaries, search, and local indexing.
          </p>
        </div>

        <select
          value={operation}
          onChange={(e) => setOperation(e.target.value)}
          className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Operations</option>
          <option value="chat_generation">chat_generation</option>
          <option value="conversation_summary">conversation_summary</option>
          <option value="memory_extraction">memory_extraction</option>
          <option value="web_search">web_search</option>
          <option value="image_search">image_search</option>
          <option value="local_embedding">local_embedding</option>
        </select>
      </div>

      {Array.isArray(data?.byOperation) && data.byOperation.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {data.byOperation.map((op) => (
            <div key={op._id} className="rounded-lg border border-border bg-card p-3 text-xs">
              <div className="font-mono font-semibold text-foreground">{op._id}</div>
              <div className="mt-1 text-muted-foreground">
                {op.count} ops · {(op.totalTokens || 0).toLocaleString()} tokens
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Operation</th>
              <th className="px-3 py-2 font-medium">Provider / Model</th>
              <th className="px-3 py-2 font-medium">Tokens (In / Out)</th>
              <th className="px-3 py-2 font-medium">Duration</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                </td>
              </tr>
            ) : !data?.logs?.length ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                  No usage logs recorded yet.
                </td>
              </tr>
            ) : (
              data.logs.map((row) => (
                <tr key={row.id}>
                  <td className="px-3 py-2 font-mono">{row.operation}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {row.provider} {row.model ? `· ${row.model}` : ""}
                  </td>
                  <td className="px-3 py-2">
                    {row.inputTokens} / {row.outputTokens}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{row.durationMs} ms</td>
                  <td className="px-3 py-2">{row.status}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {row.createdAt ? new Date(row.createdAt).toLocaleString() : ""}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

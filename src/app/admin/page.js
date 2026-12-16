"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

function StatCard({ label, value, subtext }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {subtext && <p className="mt-1 text-xs text-muted-foreground">{subtext}</p>}
    </div>
  );
}

export default function AdminOverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/overview");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load metrics.");
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const metrics = data?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">System Overview</h1>
          <p className="text-xs text-muted-foreground">
            Aggregated telemetry and operational counts. Private conversation content is never exposed.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadOverview} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span>Refresh</span>
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {metrics && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Registered Users"
            value={metrics.users.total}
            subtext={`${metrics.users.active} active · ${metrics.users.suspended} suspended · ${metrics.users.activeSessions} active sessions`}
          />
          <StatCard
            label="Guest Sessions"
            value={metrics.guests.sessions}
            subtext="Anonymous temporary trials"
          />
          <StatCard
            label="Conversations & Messages"
            value={metrics.conversations.total}
            subtext={`${metrics.conversations.messages} total messages`}
          />
          <StatCard
            label="AI Requests"
            value={metrics.usage.aiRequests}
            subtext={`${metrics.usage.failedRequests} failed · avg ${metrics.usage.avgDurationMs} ms`}
          />
          <StatCard
            label="Token Usage"
            value={metrics.usage.totalTokens.toLocaleString()}
            subtext={`${metrics.usage.inputTokens.toLocaleString()} in · ${metrics.usage.outputTokens.toLocaleString()} out`}
          />
          <StatCard
            label="Web & Image Searches"
            value={metrics.usage.searchRequests}
            subtext={`${metrics.usage.cacheHits} search cache hits`}
          />
          <StatCard
            label="Active Memories"
            value={metrics.memories.active}
            subtext="User-controlled persistent memories"
          />
          <StatCard
            label="Documents & Storage"
            value={metrics.documents.count}
            subtext={`${(metrics.documents.storageBytes / (1024 * 1024)).toFixed(2)} MB stored in GridFS`}
          />
        </div>
      )}

      {Array.isArray(data?.auditLogs) && data.auditLogs.length > 0 && (
        <div className="rounded-lg border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Recent Administrative Audit Events</h2>
          <div className="mt-3 divide-y divide-border text-xs">
            {data.auditLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-mono font-medium text-foreground">{log.action}</span>
                  {log.targetUserId && (
                    <span className="ml-2 text-muted-foreground">Target: {log.targetUserId}</span>
                  )}
                </div>
                <span className="text-muted-foreground">
                  {log.createdAt ? new Date(log.createdAt).toLocaleString() : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

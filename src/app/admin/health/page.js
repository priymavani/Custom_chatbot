"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

export default function AdminHealthPage() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch("/api/admin/health");
      const json = await res.json().catch(() => ({}));
      if (active) {
        setHealth(json.health || null);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="py-10 text-center text-muted-foreground">
        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">System Health Diagnostics</h1>
      {health && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-card p-4 text-xs space-y-2">
            <h2 className="text-sm font-semibold">Runtime &amp; Database</h2>
            <p>Status: <span className="font-mono font-medium">{health.status}</span></p>
            <p>MongoDB Connected: <span className="font-mono">{String(health.database?.connected)}</span></p>
            <p>Node.js: <span className="font-mono">{health.nodeVersion}</span></p>
            <p>Process RSS Memory: <span className="font-mono">{health.memoryRssMb} MB</span></p>
            <p>Uptime: <span className="font-mono">{health.uptimeSeconds} s</span></p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 text-xs space-y-2">
            <h2 className="text-sm font-semibold">Providers &amp; Limits</h2>
            <p>Groq API Configured: <span className="font-mono">{String(health.providers?.groqConfigured)}</span></p>
            <p>Model: <span className="font-mono">{health.providers?.model}</span></p>
            <p>SerpAPI Configured: <span className="font-mono">{String(health.providers?.serpApiConfigured)}</span></p>
            <p>User Daily AI Limit: <span className="font-mono">{health.limits?.userDailyAiRequestLimit}</span></p>
            <p>Global Daily AI Limit: <span className="font-mono">{health.limits?.globalDailyAiRequestLimit}</span></p>
          </div>
        </div>
      )}
    </div>
  );
}

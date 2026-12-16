"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/admin/users?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load users.");
      setUsers(json.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleToggleSuspend = async (user) => {
    const nextStatus = user.accountStatus === "suspended" ? "active" : "suspended";
    const confirmed = window.confirm(
      nextStatus === "suspended"
        ? `Suspend account ${user.email}? Active sessions will be revoked.`
        : `Reactivate account ${user.email}?`
    );
    if (!confirmed) return;

    setBusyId(user.id);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountStatus: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to update user status.");
      } else {
        await loadUsers();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">User Administration</h1>
          <p className="text-xs text-muted-foreground">
            Manage account status, active quotas, and role metadata.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email..."
              className="rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">User</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Usage</th>
              <th className="px-3 py-2 font-medium">Last Login</th>
              <th className="px-3 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                  No users matched your filter.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-foreground">{u.name}</div>
                    <div className="text-muted-foreground">{u.email}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">{u.role}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={
                        u.accountStatus === "suspended"
                          ? "rounded bg-destructive/15 px-2 py-0.5 text-destructive"
                          : "rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-600 dark:text-emerald-400"
                      }
                    >
                      {u.accountStatus}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {u.resourceUsage?.requests || 0} req ·{" "}
                    {(u.resourceUsage?.totalTokens || 0).toLocaleString()} tok ·{" "}
                    {u.resourceUsage?.documents || 0} docs
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant={u.accountStatus === "suspended" ? "outline" : "destructive"}
                      disabled={busyId === u.id}
                      onClick={() => handleToggleSuspend(u)}
                      className="h-7 px-2.5 text-xs"
                    >
                      {u.accountStatus === "suspended" ? "Reactivate" : "Suspend"}
                    </Button>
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

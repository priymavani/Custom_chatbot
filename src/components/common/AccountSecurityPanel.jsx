"use client";

import { useState } from "react";
import { KeyRound, LogOut, ShieldAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AccountSecurityPanel() {
  const [expanded, setExpanded] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  const handleChangePassword = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMessage({
          type: "error",
          text: json?.error?.message || "Unable to change password.",
        });
      } else {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmNewPassword("");
        setStatusMessage({
          type: "success",
          text: `Password updated (${json.revokedOtherSessions || 0} other sessions signed out).`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutAll = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/auth/logout-all", { method: "POST" });
      if (res.ok) {
        window.location.href = "/login";
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/auth/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: deletePassword,
          confirmation: deleteConfirmText,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMessage({
          type: "error",
          text: json?.error?.message || "Unable to delete account.",
        });
      } else {
        window.location.href = "/";
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      open={expanded}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
      className="rounded-md border border-border p-3 text-xs"
    >
      <summary className="flex cursor-pointer select-none items-center justify-between font-medium text-foreground">
        <span className="flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          Account Security &amp; Deletion
        </span>
        <span className="text-[11px] text-muted-foreground">Manage</span>
      </summary>

      <div className="mt-3 space-y-4 border-t border-border/60 pt-3">
        <div className="space-y-2">
          <p className="font-medium text-foreground">Change Password</p>
          <input
            type="password"
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="password"
              placeholder="New password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
            />
            <input
              type="password"
              placeholder="Confirm new password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={handleChangePassword}
              className="h-7 text-xs"
            >
              Update Password
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={handleLogoutAll}
              className="h-7 gap-1 text-xs"
            >
              <LogOut className="h-3 w-3" />
              Sign out all devices
            </Button>
          </div>
        </div>

        <div className="space-y-2 border-t border-border/60 pt-3">
          <p className="flex items-center gap-1 font-medium text-destructive">
            <ShieldAlert className="h-3.5 w-3.5" />
            Delete Account Permanently
          </p>
          <p className="text-[11px] text-muted-foreground">
            Permanently deletes your conversations, messages, memories, attachments, and sessions.
          </p>
          <input
            type="password"
            placeholder="Enter password to confirm"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder='Type "DELETE MY ACCOUNT" to confirm'
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            className="w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={busy || deleteConfirmText !== "DELETE MY ACCOUNT" || !deletePassword}
            onClick={handleDeleteAccount}
            className="h-7 gap-1 text-xs"
          >
            <Trash2 className="h-3 w-3" />
            Delete My Account
          </Button>
        </div>

        {statusMessage && (
          <p
            className={
              statusMessage.type === "error"
                ? "text-xs text-destructive"
                : "text-xs text-emerald-600 dark:text-emerald-400"
            }
          >
            {statusMessage.text}
          </p>
        )}
      </div>
    </details>
  );
}

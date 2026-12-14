"use client";

import { LogOut, Settings } from "lucide-react";

function getInitials(name, email) {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function UserAccountMenu({ user, onOpenSettings, onLogout }) {
  const initials = getInitials(user?.name, user?.email);

  return (
    <div className="space-y-1.5 border-t border-border p-2">
      <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-background text-xs font-semibold text-foreground"
          aria-hidden="true"
        >
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-foreground">
            {user?.name || "User"}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {user?.email || ""}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Log out</span>
        </button>
      </div>
    </div>
  );
}

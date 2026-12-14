"use client";

import { useEffect, useState } from "react";
import { Menu, Moon, PanelLeftOpen, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/store/chatStore";

export function ChatHeader({
  title,
  authStatus = "guest",
  guestUsage = null,
  providerName = "Groq",
  modelName = "GPT-OSS 20B",
  sidebarOpen,
  onToggleSidebar,
  onSelectTheme,
  onOpenAuthModal,
}) {
  const theme = useChatStore((s) => s.theme);
  const setTheme = useChatStore((s) => s.setTheme);
  const [resolvedDark, setResolvedDark] = useState(false);

  useEffect(() => {
    const checkDark = () => {
      if (theme === "dark") return true;
      if (theme === "light") return false;
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    };
    setResolvedDark(checkDark());
  }, [theme]);

  const handleToggleTheme = () => {
    const nextTheme = resolvedDark ? "light" : "dark";
    setTheme(nextTheme);
    onSelectTheme?.(nextTheme);
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-background px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "Toggle sidebar" : "Open sidebar"}
          className={sidebarOpen ? "md:hidden" : "inline-flex"}
        >
          <Menu className="h-4 w-4 md:hidden" />
          <PanelLeftOpen className="hidden h-4 w-4 md:block" />
        </Button>

        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate text-sm font-semibold text-foreground">
            {title || "NovaChat"}
          </span>
          <span className="hidden rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-block">
            {providerName} · {modelName}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {authStatus === "guest" && guestUsage && (
          <button
            type="button"
            onClick={() => onOpenAuthModal?.("login")}
            className="hidden rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-block"
          >
            Guest · {guestUsage.remainingRequests}/{guestUsage.maxRequests} free
          </button>
        )}

        <span className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:hidden">
          {modelName}
        </span>

        {authStatus === "guest" && onOpenAuthModal && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenAuthModal("login")}
            className="h-7 px-2.5 text-xs md:hidden"
          >
            Log in
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleToggleTheme}
          aria-label={resolvedDark ? "Switch to light theme" : "Switch to dark theme"}
          title={resolvedDark ? "Light mode" : "Dark mode"}
        >
          {resolvedDark ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </Button>
      </div>
    </header>
  );
}

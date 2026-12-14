"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "es", label: "Spanish" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "hi", label: "Hindi" },
  { value: "ja", label: "Japanese" },
];

export function SettingsDialog({
  open,
  onOpenChange,
  user,
  providerName = "Groq",
  modelId = "openai/gpt-oss-20b",
  modelName = "GPT-OSS 20B",
  onUpdateProfile,
  onUpdateSettings,
}) {
  const theme = useChatStore((s) => s.theme);
  const setTheme = useChatStore((s) => s.setTheme);

  const [displayName, setDisplayName] = useState(user?.name || "");
  const [preferredLanguage, setPreferredLanguage] = useState(
    user?.preferences?.preferredLanguage || "en"
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (open) {
      setDisplayName(user?.name || "");
      setPreferredLanguage(user?.preferences?.preferredLanguage || "en");
      setFeedback(null);
    }
  }, [open, user]);

  const handleThemeSelect = async (nextTheme) => {
    setTheme(nextTheme);
    if (onUpdateSettings) {
      await onUpdateSettings({ theme: nextTheme });
    }
  };

  const handleSaveProfileAndLanguage = async (e) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      setFeedback({ type: "error", message: "Display name must be at least 2 characters." });
      return;
    }

    setSaving(true);
    try {
      if (onUpdateProfile && trimmedName !== user?.name) {
        const res = await onUpdateProfile({ name: trimmedName });
        if (!res?.ok) {
          setFeedback({ type: "error", message: res?.error || "Unable to save profile." });
          return;
        }
      }

      if (
        onUpdateSettings &&
        preferredLanguage !== (user?.preferences?.preferredLanguage || "en")
      ) {
        const res = await onUpdateSettings({ preferredLanguage });
        if (!res?.ok) {
          setFeedback({
            type: "error",
            message: res?.error || "Unable to save language preference.",
          });
          return;
        }
      }

      setFeedback({ type: "success", message: "Preferences saved." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Manage your profile, appearance, and assistant preferences.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSaveProfileAndLanguage} className="space-y-5 pt-2">
          {user && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-display-name"
                  className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
                >
                  Display Name
                </label>
                <input
                  id="settings-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-language"
                  className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
                >
                  Preferred Language
                </label>
                <select
                  id="settings-language"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.value} value={lang.value}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Theme
            </span>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleThemeSelect(option.value)}
                    aria-pressed={active}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "border-primary bg-accent text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">AI Provider</span>
              <span className="font-medium text-foreground">{providerName}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Model</span>
              <span className="font-medium text-foreground">{modelName}</span>
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">{modelId}</div>
          </div>

          {feedback && (
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs",
                feedback.type === "error" ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
              )}
            >
              {feedback.type === "success" && <Check className="h-3.5 w-3.5" />}
              <span>{feedback.message}</span>
            </p>
          )}

          {user && (
            <div className="flex justify-end border-t border-border pt-3">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

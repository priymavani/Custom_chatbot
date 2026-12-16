"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const CATEGORY_OPTIONS = [
  { value: "identity", label: "Identity" },
  { value: "preferences", label: "Preferences" },
  { value: "education", label: "Education" },
  { value: "skills", label: "Skills" },
  { value: "projects", label: "Projects" },
  { value: "goals", label: "Goals" },
  { value: "custom_instructions", label: "Custom Instructions" },
  { value: "other", label: "Other" },
];

export function AddMemoryDialog({
  open,
  onOpenChange,
  initialMemory = null,
  onSaved,
}) {
  const isEditing = Boolean(initialMemory?.id);
  const [category, setCategory] = useState("preferences");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setCategory(initialMemory?.category || "preferences");
      setKey(initialMemory?.key || "");
      setValue(initialMemory?.value || "");
      setDescription(initialMemory?.description || "");
      setError(null);
      setSubmitting(false);
    }
  }, [open, initialMemory]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setError("Memory value is required.");
      return;
    }

    setSubmitting(true);
    try {
      const url = isEditing
        ? `/api/memories/${initialMemory.id}`
        : "/api/memories";
      const method = isEditing ? "PATCH" : "POST";

      const payload = isEditing
        ? {
            category,
            value: trimmedValue,
            description: description.trim() || trimmedValue,
          }
        : {
            category,
            ...(key.trim() ? { key: key.trim() } : {}),
            value: trimmedValue,
            description: description.trim() || trimmedValue,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error?.message || "Unable to save memory.");
        return;
      }

      onSaved?.(json.memory, isEditing ? "updated" : "created");
      onOpenChange(false);
    } catch {
      setError("Network error while saving memory.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit Memory" : "Add Memory"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update how NovaChat remembers this detail across conversations."
              : "Save a durable preference, profile detail, or instruction for NovaChat to remember."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="memory-category"
              className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              Category
            </label>
            <select
              id="memory-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {!isEditing && (
            <div className="space-y-1.5">
              <label
                htmlFor="memory-key"
                className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
              >
                Memory Key (optional)
              </label>
              <input
                id="memory-key"
                type="text"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="e.g., preferences.programming_language"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="memory-value"
              className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              Value
            </label>
            <textarea
              id="memory-value"
              rows={2}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="e.g., JavaScript and Next.js"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="memory-description"
              className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              Summary Description
            </label>
            <input
              id="memory-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., You prefer JavaScript and Next.js."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : isEditing ? (
                "Update Memory"
              ) : (
                "Save Memory"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

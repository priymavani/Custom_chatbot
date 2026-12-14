"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export function NewChatButton({ onClick, disabled = false }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      disabled={disabled}
      className="w-full justify-start gap-2.5 border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
    >
      <Plus className="h-4 w-4" />
      <span>New chat</span>
    </Button>
  );
}

"use client";

import { Bot, Code2, Compass, FileText, Lightbulb } from "lucide-react";
import { ASSISTANT_IDENTITY } from "@/config/identity.config";

const SUGGESTED_PROMPTS = [
  {
    icon: Lightbulb,
    title: "Explain a concept",
    prompt: "Explain how transformers and attention mechanisms work in plain English.",
  },
  {
    icon: Code2,
    title: "Write clean code",
    prompt: "Write a reusable JavaScript debounce function with a clear usage example.",
  },
  {
    icon: FileText,
    title: "Compare options",
    prompt: "Compare REST vs GraphQL APIs in a concise markdown table.",
  },
  {
    icon: Compass,
    title: "Plan a study roadmap",
    prompt: "Create a structured 4-week study plan for learning modern full-stack web development.",
  },
];

export function EmptyState({ onSelectPrompt, disabled = false }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background text-foreground shadow-sm">
        <Bot className="h-5 w-5" />
      </div>

      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        Welcome to {ASSISTANT_IDENTITY.name}
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        I&apos;m {ASSISTANT_IDENTITY.name}, an intelligent AI assistant designed to help
        you learn, create, and solve problems.
      </p>

      <div className="mt-7 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SUGGESTED_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              disabled={disabled}
              onClick={() => onSelectPrompt(item.prompt)}
              className="flex items-start gap-3 rounded-lg border border-border bg-background p-3.5 text-left transition-colors hover:bg-accent/60 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">{item.title}</div>
                <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                  {item.prompt}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

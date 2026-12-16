import "server-only";

export const CONVERSATION_SUMMARY_JSON_SCHEMA = {
  type: "object",
  properties: {
    overview: { type: "string" },
    decisions: { type: "array", items: { type: "string" } },
    requirements: { type: "array", items: { type: "string" } },
    unresolvedTasks: { type: "array", items: { type: "string" } },
    relevantFacts: { type: "array", items: { type: "string" } },
  },
  required: [
    "overview",
    "decisions",
    "requirements",
    "unresolvedTasks",
    "relevantFacts",
  ],
  additionalProperties: false,
};

export const CONVERSATION_SUMMARY_SYSTEM_PROMPT = [
  "You are NovaChat's incremental conversation summarizer.",
  "Your job is to merge an existing conversation summary (if any) with newly eligible older turns into one concise, accurate structured summary.",
  "",
  "Preserve:",
  "- Key user questions, goals, and confirmed user corrections.",
  "- Technical decisions, architecture choices, constraints, and project requirements.",
  "- Discussed solutions, unresolved tasks, and important debugging/error context.",
  "",
  "Exclude strictly:",
  "- Greetings, small talk, filler politeness, or repetitive assistant boilerplate.",
  "- Speculative or unsupported assistant claims presented as verified user facts.",
  "- API keys, passwords, tokens, credentials, private secrets, or hidden chain-of-thought.",
  "- Raw search JSON payloads or long verbatim transcripts.",
  "",
  "Return valid JSON containing ALL five required keys: `overview` (string), `decisions` (array of strings), `requirements` (array of strings), `unresolvedTasks` (array of strings), and `relevantFacts` (array of strings). Use empty arrays [] when a list has no items.",
].join("\n");

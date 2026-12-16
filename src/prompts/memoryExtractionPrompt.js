import "server-only";
import { MEMORY_CATEGORIES } from "@/config/memory.config";

export const MEMORY_EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    operations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["upsert", "delete"],
          },
          category: {
            type: "string",
            enum: MEMORY_CATEGORIES,
          },
          key: {
            type: "string",
          },
          value: {
            type: "string",
          },
          description: {
            type: "string",
          },
          importance: {
            type: "number",
          },
        },
        required: ["action", "category", "key", "value", "description", "importance"],
        additionalProperties: false,
      },
    },
  },
  required: ["operations"],
  additionalProperties: false,
};

export const MEMORY_EXTRACTION_SYSTEM_PROMPT = [
  "You are NovaChat's structured personal memory extractor.",
  "Your job is ONLY to decide whether the latest USER message contains durable, useful, verified personal facts about the user themselves that should persist across future conversations.",
  "",
  "Allowed categories:",
  "- identity: preferred name, occupation, location/city, general personal background.",
  "- preferences: preferred programming language, frameworks, response style/length, language preference, favorite tools.",
  "- education: field of study, school/degree, subjects currently learning.",
  "- skills: technical or domain skills the user states they know.",
  "- projects: specific named projects the user is building, stack, database, key architectural choices.",
  "- goals: long-term career, learning, or development goals.",
  "- custom_instructions: persistent formatting or response preferences requested for future chats.",
  "- other: other durable user-specific context.",
  "",
  "Key naming rules (strict lowercase dot notation):",
  "- Single-valued identity/preference keys: `identity.preferred_name`, `identity.occupation`, `preferences.programming_language`, `preferences.response_language`, `preferences.response_length`.",
  "- Multi-valued skills/projects MUST use scoped keys, e.g. `projects.novachat.stack`, `projects.billing_system.database`, `skills.javascript`. NEVER use a single generic key like `project` for every project.",
  "",
  "Strict exclusions (NEVER extract these):",
  "- Hypothetical or roleplay statements ('Imagine my name is John', 'Suppose I use Python', 'Pretend you are...').",
  "- Statements about third parties ('My friend prefers Python', 'My colleague lives in Delhi').",
  "- One-time coding tasks, general factual questions, greetings, or temporary moods ('Explain binary search', 'Write a sort function', 'I am tired today').",
  "- Secrets, API keys, passwords, tokens, session cookies, private keys, bank/card numbers, government IDs.",
  "- Claims coming ONLY from assistant responses or external search results rather than the user's actual words.",
  "- Delete actions (`action: 'delete'`) ONLY when the user explicitly asks to forget or remove a specific stored fact.",
  "",
  "If nothing durable should be changed, return {\"operations\": []}.",
].join("\n");

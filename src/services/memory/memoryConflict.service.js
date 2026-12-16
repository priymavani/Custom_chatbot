import "server-only";

export function isSingleValuedMemoryKey(key, category) {
  if (!key) return false;
  const lower = String(key).toLowerCase();

  // Scoped project, skill, education, and goal items remain independent by full key
  if (
    lower.startsWith("projects.") ||
    lower.startsWith("skills.") ||
    lower.startsWith("education.") ||
    lower.startsWith("goals.")
  ) {
    return false;
  }

  // Exact single-valued identity & preference keys supersede older values
  if (lower.startsWith("identity.") || lower.startsWith("preferences.")) {
    return true;
  }

  return category === "identity" || category === "preferences";
}

function normalizeForComparison(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves deduplication and conflict precedence between an incoming memory
 * candidate and existing active records sharing the same normalized key.
 */
export function resolveMemoryConflict({ existingActive, incoming, source = "automatic" }) {
  if (!existingActive) {
    return { decision: "create", target: null, updates: null };
  }

  const sameValue =
    normalizeForComparison(existingActive.value) === normalizeForComparison(incoming.value) &&
    existingActive.category === incoming.category;

  if (sameValue) {
    // Avoid redundant writes if the confirmed fact is unchanged
    const sameDescription =
      normalizeForComparison(existingActive.description) ===
      normalizeForComparison(incoming.description);
    if (sameDescription || source === "automatic") {
      return { decision: "noop", target: existingActive, updates: null };
    }
    return {
      decision: "update",
      target: existingActive,
      updates: {
        description: incoming.description,
        importance: Math.max(existingActive.importance ?? 0.7, incoming.importance ?? 0.7),
      },
    };
  }

  // Automatic low-confidence extraction must not silently overwrite explicit/manual facts
  const existingIsExplicit =
    existingActive.source === "explicit" || existingActive.source === "manual";
  if (source === "automatic" && existingIsExplicit && (incoming.importance ?? 0.7) < 0.85) {
    return { decision: "skip", target: existingActive, updates: null };
  }

  return {
    decision: "update",
    target: existingActive,
    updates: {
      category: incoming.category,
      value: incoming.value,
      description: incoming.description,
      importance: incoming.importance,
      source:
        source === "manual" || source === "explicit"
          ? source
          : existingActive.source,
    },
  };
}

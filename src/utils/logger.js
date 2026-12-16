import "server-only";

const SENSITIVE_PATTERNS = [
  /gsk_[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9_-]{10,}/g,
  /mongodb(?:\+srv)?:\/\/[^\s"']+/gi,
  /Bearer\s+[A-Za-z0-9._-]{10,}/gi,
];

export function redactSensitiveText(input) {
  let out = String(input ?? "");
  for (const regex of SENSITIVE_PATTERNS) {
    out = out.replace(regex, "[REDACTED]");
  }
  return out;
}

export function logStructured(level, event, details = {}) {
  const safeDetails = {};
  for (const [k, v] of Object.entries(details || {})) {
    const lowerKey = k.toLowerCase();
    if (
      lowerKey.includes("password") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("token") ||
      lowerKey.includes("apikey") ||
      lowerKey.includes("prompt")
    ) {
      safeDetails[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      safeDetails[k] = redactSensitiveText(v);
    } else {
      safeDetails[k] = v;
    }
  }

  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...safeDetails,
  });

  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else if (process.env.NODE_ENV !== "test") {
    console.log(line);
  }
}

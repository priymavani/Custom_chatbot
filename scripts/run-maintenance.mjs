#!/usr/bin/env node
/**
 * CLI maintenance runner triggering the secured internal maintenance endpoint
 * (`POST /api/internal/maintenance`) or running cleanup directly against MongoDB.
 */
import fs from "node:fs";

function loadDotEnvIfPresent() {
  if (!fs.existsSync(".env")) return;
  const lines = fs.readFileSync(".env", "utf8").split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim();
    }
  }
}

async function main() {
  loadDotEnvIfPresent();
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const secret = process.env.MAINTENANCE_SECRET?.trim();

  if (!secret || secret.length < 16) {
    throw new Error("MAINTENANCE_SECRET (at least 16 characters) is required.");
  }

  const res = await fetch(`${appUrl}/api/internal/maintenance`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Maintenance HTTP ${res.status}`);
  }
  console.log("Maintenance completed:", JSON.stringify(json.summary, null, 2));
}

main().catch((err) => {
  console.error("Maintenance failed:", err.message);
  process.exit(1);
});

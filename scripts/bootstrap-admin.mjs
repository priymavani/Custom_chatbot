#!/usr/bin/env node
/**
 * Securely creates or promotes an administrator user in MongoDB without
 * hardcoding credentials in source code.
 *
 * Usage:
 *   ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD="..." node scripts/bootstrap-admin.mjs
 */
import fs from "node:fs";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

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

  const uri = process.env.MONGODB_URI?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  const name = process.env.ADMIN_NAME?.trim() || "NovaChat Administrator";

  if (!uri) {
    throw new Error("MONGODB_URI is required.");
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Valid ADMIN_EMAIL environment variable is required.");
  }

  await mongoose.connect(uri, { bufferCommands: false });
  const usersCol = mongoose.connection.db.collection("users");
  const existing = await usersCol.findOne({ email });

  if (existing) {
    await usersCol.updateOne(
      { _id: existing._id },
      { $set: { role: "admin", accountStatus: "active", updatedAt: new Date() } }
    );
    console.log(`Promoted existing account (${email}) to admin role.`);
  } else {
    if (!password || password.length < 8) {
      throw new Error(
        "ADMIN_PASSWORD (at least 8 characters) is required when creating a new admin account."
      );
    }
    const rounds = Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || "12", 10);
    const passwordHash = await bcrypt.hash(password, rounds);
    const now = new Date();
    await usersCol.insertOne({
      name,
      email,
      passwordHash,
      avatarUrl: null,
      role: "admin",
      accountStatus: "active",
      preferences: {
        theme: "system",
        preferredLanguage: "en",
        memoryEnabled: true,
        automaticMemoryEnabled: true,
        crossChatHistoryEnabled: false,
        customInstructions: "",
        responseStyle: "balanced",
        applyCustomInstructionsInTemp: false,
      },
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    console.log(`Created administrator account (${email}).`);
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("Admin bootstrap failed:", err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

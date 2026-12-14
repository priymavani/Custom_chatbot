import "server-only";
import bcrypt from "bcryptjs";
import { getAuthConfig } from "@/config/app.config";
import { MAX_BCRYPT_PASSWORD_BYTES } from "@/validations/auth.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

/**
 * Hashes a plaintext password using bcryptjs after validating UTF-8 byte length.
 */
export async function hashPassword(password) {
  if (typeof password !== "string" || password.length === 0) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Password is required.", {
      status: 400,
    });
  }

  if (Buffer.byteLength(password, "utf8") > MAX_BCRYPT_PASSWORD_BYTES) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`,
      { status: 400 }
    );
  }

  const { bcryptSaltRounds } = getAuthConfig();
  return bcrypt.hash(password, bcryptSaltRounds);
}

/**
 * Compares a submitted plaintext password with a stored bcrypt hash.
 */
export async function verifyPassword(password, passwordHash) {
  if (typeof password !== "string" || typeof passwordHash !== "string" || !passwordHash) {
    return false;
  }

  if (Buffer.byteLength(password, "utf8") > MAX_BCRYPT_PASSWORD_BYTES) {
    return false;
  }

  return bcrypt.compare(password, passwordHash);
}

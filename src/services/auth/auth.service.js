import "server-only";
import { connectToDatabase } from "@/lib/mongodb";
import User, { toPublicUser } from "@/models/User";
import { hashPassword, verifyPassword } from "@/services/auth/password.service";
import {
  createSession,
  revokeSessionByToken,
} from "@/services/auth/session.service";
import {
  loginSchema,
  parseWithSchema,
  registerSchema,
} from "@/validations/auth.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

/**
 * Registers a new user account, hashes the password, and opens an authenticated session.
 */
export async function registerUser(payload, { userAgent = null } = {}) {
  const input = parseWithSchema(registerSchema, payload);
  await connectToDatabase();

  const existing = await User.findOne({ email: input.email }).select("_id").lean();
  if (existing) {
    throw new AppError(
      ERROR_CODES.DUPLICATE_EMAIL,
      "An account with this email address already exists.",
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(input.password);

  let user;
  try {
    user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      lastLoginAt: new Date(),
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(
        ERROR_CODES.DUPLICATE_EMAIL,
        "An account with this email address already exists.",
        { status: 409, cause: error }
      );
    }
    throw error;
  }

  const { token, expiresAt } = await createSession(user._id, { userAgent });

  return {
    user: toPublicUser(user),
    token,
    expiresAt,
  };
}

/**
 * Authenticates a user by email and password, returning generic errors on failure.
 */
export async function loginUser(payload, { userAgent = null } = {}) {
  const input = parseWithSchema(loginSchema, payload);
  await connectToDatabase();

  const user = await User.findOne({ email: input.email }).select("+passwordHash");
  if (!user) {
    throw new AppError(
      ERROR_CODES.INVALID_CREDENTIALS,
      "Invalid email or password.",
      { status: 401 }
    );
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(
      ERROR_CODES.INVALID_CREDENTIALS,
      "Invalid email or password.",
      { status: 401 }
    );
  }

  if (user.accountStatus === "suspended") {
    throw new AppError(
      ERROR_CODES.ACCOUNT_SUSPENDED,
      "This account has been suspended. Please contact an administrator.",
      { status: 403 }
    );
  }

  user.lastLoginAt = new Date();
  await user.save();

  const { token, expiresAt } = await createSession(user._id, { userAgent });

  return {
    user: toPublicUser(user),
    token,
    expiresAt,
  };
}

export async function logoutUser(token) {
  await revokeSessionByToken(token);
}

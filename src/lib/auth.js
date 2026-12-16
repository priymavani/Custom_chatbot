import "server-only";
import { cookies } from "next/headers";
import { getAuthConfig, getGuestConfig } from "@/config/app.config";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { toPublicUser } from "@/models/User";
import {
  createSession as createDbSession,
  revokeSessionByToken,
  validateSessionToken,
} from "@/services/auth/session.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export function setSessionCookie(response, token, expiresAt) {
  const { cookieName, isProduction } = getAuthConfig();
  response.cookies.set({
    name: cookieName,
    value: token,
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response) {
  const { cookieName, isProduction } = getAuthConfig();
  response.cookies.set({
    name: cookieName,
    value: "",
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionTokenFromCookies() {
  const { cookieName } = getAuthConfig();
  const cookieStore = await cookies();
  return cookieStore.get(cookieName)?.value || null;
}

export async function getCurrentSession() {
  const token = await getSessionTokenFromCookies();
  if (!token) return null;
  return validateSessionToken(token);
}

export async function getCurrentUser() {
  const sessionData = await getCurrentSession();
  if (!sessionData) return null;
  return toPublicUser(sessionData.user);
}

export async function requireAuth() {
  const sessionData = await getCurrentSession();
  if (!sessionData) {
    throw new AppError(
      ERROR_CODES.UNAUTHORIZED,
      "Authentication required. Please log in to continue.",
      { status: 401 }
    );
  }
  return {
    session: sessionData.session,
    user: toPublicUser(sessionData.user),
    userId: String(sessionData.user._id),
  };
}

export async function requireAdmin() {
  const { adminDashboardEnabled } = getFeatureAndLimitsConfig();
  if (!adminDashboardEnabled) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      "Administrator dashboard is disabled on this server.",
      { status: 403 }
    );
  }

  const auth = await requireAuth();
  if (auth.user?.role !== "admin") {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      "Administrator privileges are required for this action.",
      { status: 403 }
    );
  }

  return auth;
}

export const createSession = createDbSession;
export const revokeSession = revokeSessionByToken;

export function setGuestCookie(response, token, expiresAt) {
  const { cookieName, isProduction } = getGuestConfig();
  response.cookies.set({
    name: cookieName,
    value: token,
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearGuestCookie(response) {
  const { cookieName, isProduction } = getGuestConfig();
  response.cookies.set({
    name: cookieName,
    value: "",
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getGuestTokenFromCookies() {
  const { cookieName } = getGuestConfig();
  const cookieStore = await cookies();
  return cookieStore.get(cookieName)?.value || null;
}

/**
 * Validates Origin/Referer headers on state-changing API requests to mitigate CSRF.
 */
export function assertSameOrigin(request) {
  const method = String(request.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new AppError(ERROR_CODES.FORBIDDEN, "Cross-site request blocked.", {
      status: 403,
    });
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }

  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.trim();

  if (!host) {
    return;
  }

  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.host !== host) {
      throw new AppError(ERROR_CODES.FORBIDDEN, "Cross-origin request blocked.", {
        status: 403,
      });
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ERROR_CODES.FORBIDDEN, "Invalid request origin.", {
      status: 403,
    });
  }
}

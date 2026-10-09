import { cookies } from "next/headers";

import { prisma } from "@/lib/db/prisma";

import { SESSION_COOKIE_NAME } from "./config";
import { AuthError } from "./errors";
import { getSessionFromToken } from "./session";
import type { AuthSession, AuthUser } from "./types";

type AuthenticationOptions = {
  allowPasswordChangeRequired?: boolean;
};

export async function getCurrentSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  return getSessionFromToken(cookieStore.get(SESSION_COOKIE_NAME)?.value, prisma);
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  return (await getCurrentSession())?.user ?? null;
}

export async function requireAuthenticatedUser(
  options: AuthenticationOptions = {},
): Promise<AuthUser> {
  const session = await getCurrentSession();

  if (!session) {
    throw new AuthError(
      "NOT_AUTHENTICATED",
      "Authentication is required.",
      401,
    );
  }

  assertPasswordChangeState(session.user, options);
  return session.user;
}

export async function requirePermission(
  permission: string,
  options: AuthenticationOptions = {},
): Promise<AuthUser> {
  const user = await requireAuthenticatedUser(options);
  assertPermission(user, permission);
  return user;
}

export function assertPermission(user: AuthUser, permission: string): void {
  if (!user.permissions.includes(permission)) {
    throw new AuthError("NOT_AUTHORIZED", "Permission is required.", 403);
  }
}

export function assertPasswordChangeState(
  user: AuthUser,
  options: AuthenticationOptions = {},
): void {
  if (user.mustChangePassword && !options.allowPasswordChangeRequired) {
    throw new AuthError(
      "PASSWORD_CHANGE_REQUIRED",
      "Password change is required before continuing.",
      403,
    );
  }
}

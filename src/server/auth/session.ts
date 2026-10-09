import { createHash, randomBytes } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  SESSION_TOKEN_BYTES,
} from "./config";
import { authUserSelect, toAuthUser } from "./permissions";
import type { AuthSession, SessionMetadata } from "./types";

type DatabaseClient = PrismaClient | Prisma.TransactionClient;

const sessionAuthSelect = Prisma.validator<Prisma.SessionSelect>()({
  id: true,
  userId: true,
  expiresAt: true,
  revokedAt: true,
  user: {
    select: authUserSelect,
  },
});

export type CreatedSession = {
  id: string;
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
};

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export async function createSession(
  userId: string,
  metadata: SessionMetadata = {},
  client: DatabaseClient = prisma,
  now = new Date(),
): Promise<CreatedSession> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1_000);
  const session = await client.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      ipAddress: sanitizeMetadataValue(metadata.ipAddress, 128),
      userAgent: sanitizeMetadataValue(metadata.userAgent, 512),
    },
    select: {
      id: true,
    },
  });

  return {
    id: session.id,
    rawToken,
    tokenHash,
    expiresAt,
  };
}

export async function getSessionFromToken(
  rawToken: string | null | undefined,
  client: DatabaseClient = prisma,
  now = new Date(),
): Promise<AuthSession | null> {
  if (!rawToken || rawToken.length > 1_024) {
    return null;
  }

  const session = await client.session.findUnique({
    where: {
      tokenHash: hashSessionToken(rawToken),
    },
    select: sessionAuthSelect,
  });

  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= now.getTime() ||
    !session.user.isActive
  ) {
    return null;
  }

  return {
    id: session.id,
    userId: session.userId,
    expiresAt: session.expiresAt,
    user: toAuthUser(session.user),
  };
}

export async function getSessionFromRequest(
  request: Request,
  client: DatabaseClient = prisma,
  now = new Date(),
): Promise<AuthSession | null> {
  return getSessionFromToken(
    getCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME),
    client,
    now,
  );
}

export async function revokeSession(
  sessionId: string,
  client: DatabaseClient = prisma,
  now = new Date(),
): Promise<boolean> {
  const result = await client.session.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  });

  return result.count > 0;
}

export async function revokeAllUserSessions(
  userId: string,
  client: DatabaseClient = prisma,
  now = new Date(),
): Promise<number> {
  const result = await client.session.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  });

  return result.count;
}

export function getCookieValue(
  cookieHeader: string | null,
  configuredName = process.env.SESSION_COOKIE_NAME,
): string | null {
  const cookieName = configuredName?.trim() || "discovery_session";

  for (const part of cookieHeader?.split(";") ?? []) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex < 0) {
      continue;
    }

    const name = part.slice(0, separatorIndex).trim();
    if (name !== cookieName) {
      continue;
    }

    const value = part.slice(separatorIndex + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return null;
}

function sanitizeMetadataValue(
  value: string | undefined,
  maximumLength: number,
): string | undefined {
  const sanitized = value?.trim().slice(0, maximumLength);
  return sanitized || undefined;
}

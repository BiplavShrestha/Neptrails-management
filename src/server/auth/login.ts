import { Prisma, type PrismaClient } from "@prisma/client";

import {
  AUTH_LOCK_DURATION_SECONDS,
  AUTH_MAX_FAILED_ATTEMPTS,
  AUTH_TRANSACTION_ATTEMPTS,
} from "./config";
import { AuthError } from "./errors";
import { normalizeEmail } from "./email";
import { authUserSelect, toAuthUser } from "./permissions";
import { hashPassword, verifyPassword } from "./password";
import { createSession, type CreatedSession } from "./session";
import type { AuthUser, SessionMetadata } from "./types";

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";
const DUMMY_PASSWORD = "not-a-real-user-password";

const loginUserSelect = Prisma.validator<Prisma.UserSelect>()({
  ...authUserSelect,
  passwordHash: true,
  failedLoginAttempts: true,
  lockedUntil: true,
});

type LoginDependencies = {
  now?: () => Date;
  verifyPassword?: typeof verifyPassword;
  createSession?: typeof createSession;
  dummyPasswordHash?: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type LoginResult = {
  user: AuthUser;
  session: CreatedSession;
};

type TransactionResult =
  | { ok: true; value: LoginResult }
  | { ok: false };

let dummyPasswordHashPromise: Promise<string> | undefined;

export async function loginWithPassword(
  client: PrismaClient,
  input: LoginInput,
  metadata: SessionMetadata = {},
  dependencies: LoginDependencies = {},
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  const nowFactory = dependencies.now ?? (() => new Date());
  const passwordVerifier = dependencies.verifyPassword ?? verifyPassword;
  const sessionCreator = dependencies.createSession ?? createSession;

  for (
    let attempt = 1;
    attempt <= AUTH_TRANSACTION_ATTEMPTS;
    attempt += 1
  ) {
    try {
      const result = await client.$transaction(
        async (transaction): Promise<TransactionResult> => {
          const now = nowFactory();
          const user = await transaction.user.findUnique({
            where: { email },
            select: loginUserSelect,
          });

          if (!user || !user.isActive) {
            await passwordVerifier(
              await getDummyPasswordHash(dependencies.dummyPasswordHash),
              input.password,
            );
            return { ok: false };
          }

          if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
            await passwordVerifier(
              await getDummyPasswordHash(dependencies.dummyPasswordHash),
              input.password,
            );
            return { ok: false };
          }

          const passwordIsValid = await passwordVerifier(
            user.passwordHash,
            input.password,
          );

          if (!passwordIsValid) {
            const lockExpired =
              user.lockedUntil !== null &&
              user.lockedUntil.getTime() <= now.getTime();
            const nextFailedAttempts =
              (lockExpired ? 0 : user.failedLoginAttempts) + 1;
            const lockedUntil =
              nextFailedAttempts >= AUTH_MAX_FAILED_ATTEMPTS
                ? new Date(now.getTime() + AUTH_LOCK_DURATION_SECONDS * 1_000)
                : null;

            await transaction.user.update({
              where: { id: user.id },
              data: {
                failedLoginAttempts: nextFailedAttempts,
                lockedUntil,
              },
              select: { id: true },
            });

            return { ok: false };
          }

          await transaction.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: 0,
              lockedUntil: null,
              lastLoginAt: now,
            },
            select: { id: true },
          });

          const session = await sessionCreator(
            user.id,
            metadata,
            transaction,
            now,
          );

          await transaction.auditLog.create({
            data: {
              actorId: user.id,
              action: "AUTH_LOGIN_SUCCEEDED",
              entityType: "User",
              entityId: user.id,
              entityLabel: user.email,
              metadata: {
                source: "web-login",
                sessionId: session.id,
              },
            },
            select: { id: true },
          });

          return {
            ok: true,
            value: {
              user: toAuthUser(user),
              session,
            },
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 10_000,
        },
      );

      if (!result.ok) {
        throw invalidCredentialsError();
      }

      return result.value;
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }

      if (isSerializationConflict(error) && attempt < AUTH_TRANSACTION_ATTEMPTS) {
        continue;
      }

      throw new AuthError(
        "AUTHENTICATION_UNAVAILABLE",
        "Authentication is temporarily unavailable.",
        503,
      );
    }
  }

  throw new AuthError(
    "AUTHENTICATION_UNAVAILABLE",
    "Authentication is temporarily unavailable.",
    503,
  );
}

function invalidCredentialsError(): AuthError {
  return new AuthError("INVALID_CREDENTIALS", INVALID_CREDENTIALS_MESSAGE, 401);
}

async function getDummyPasswordHash(provided?: string): Promise<string> {
  if (provided) {
    return provided;
  }

  dummyPasswordHashPromise ??= hashPassword(DUMMY_PASSWORD);
  return dummyPasswordHashPromise;
}

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

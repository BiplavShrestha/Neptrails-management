import { Prisma, type PrismaClient } from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "./config";
import { AuthError } from "./errors";
import {
  hashPassword,
  PasswordValidationError,
  validatePassword,
  verifyPassword,
} from "./password";

type ChangePasswordDependencies = {
  now?: () => Date;
  hashPassword?: typeof hashPassword;
  verifyPassword?: typeof verifyPassword;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type ChangePasswordResult = {
  success: true;
  mustChangePassword: false;
};

export async function changePassword(
  client: PrismaClient,
  currentSessionId: string,
  input: ChangePasswordInput,
  dependencies: ChangePasswordDependencies = {},
): Promise<ChangePasswordResult> {
  try {
    validatePassword(input.newPassword);
  } catch (error) {
    if (error instanceof PasswordValidationError) {
      throw new AuthError("VALIDATION_ERROR", error.message, 400);
    }
    throw error;
  }

  const nowFactory = dependencies.now ?? (() => new Date());
  const passwordHasher = dependencies.hashPassword ?? hashPassword;
  const passwordVerifier = dependencies.verifyPassword ?? verifyPassword;

  for (
    let attempt = 1;
    attempt <= AUTH_TRANSACTION_ATTEMPTS;
    attempt += 1
  ) {
    try {
      return await client.$transaction(
        async (transaction): Promise<ChangePasswordResult> => {
          const now = nowFactory();
          const session = await transaction.session.findUnique({
            where: { id: currentSessionId },
            select: {
              id: true,
              userId: true,
              expiresAt: true,
              revokedAt: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  isActive: true,
                  passwordHash: true,
                },
              },
            },
          });

          if (
            !session ||
            session.revokedAt !== null ||
            session.expiresAt.getTime() <= now.getTime() ||
            !session.user.isActive ||
            session.user.id !== session.userId
          ) {
            throw new AuthError(
              "NOT_AUTHENTICATED",
              "Authentication is required.",
              401,
            );
          }

          const currentPasswordIsValid = await passwordVerifier(
            session.user.passwordHash,
            input.currentPassword,
          );

          if (!currentPasswordIsValid) {
            throw new AuthError(
              "INVALID_CURRENT_PASSWORD",
              "Current password is incorrect.",
              400,
            );
          }

          const newPasswordHash = await passwordHasher(input.newPassword);

          await transaction.user.update({
            where: { id: session.userId },
            data: {
              passwordHash: newPasswordHash,
              passwordChangedAt: now,
              mustChangePassword: false,
            },
            select: { id: true },
          });

          await transaction.session.updateMany({
            where: {
              userId: session.userId,
              id: { not: session.id },
              revokedAt: null,
              expiresAt: { gt: now },
            },
            data: {
              revokedAt: now,
            },
          });

          await transaction.auditLog.create({
            data: {
              actorId: session.userId,
              action: "PASSWORD_CHANGED",
              entityType: "User",
              entityId: session.userId,
              entityLabel: session.user.email,
              metadata: {
                source: "self-service",
              },
            },
            select: { id: true },
          });

          return {
            success: true,
            mustChangePassword: false,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 15_000,
        },
      );
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }

      if (isSerializationConflict(error) && attempt < AUTH_TRANSACTION_ATTEMPTS) {
        continue;
      }

      throw new AuthError(
        "AUTHENTICATION_UNAVAILABLE",
        "Password change is temporarily unavailable.",
        503,
      );
    }
  }

  throw new AuthError(
    "AUTHENTICATION_UNAVAILABLE",
    "Password change is temporarily unavailable.",
    503,
  );
}

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

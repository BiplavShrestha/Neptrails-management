import { Prisma, type PrismaClient } from "@prisma/client";

import { EmailValidationError, validateEmail } from "./email";
import {
  hashPassword,
  PasswordValidationError,
  validatePassword,
} from "./password";
import { SUPER_ADMIN_STATE_LOCK_ID } from "./security-lock";

const SUPER_ADMIN_ROLE_NAME = "SUPER_ADMIN";
const BOOTSTRAP_TRANSACTION_ATTEMPTS = 3;
const SENSITIVE_ENVIRONMENT_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "POSTGRES_PASSWORD",
  "SESSION_SECRET",
  "CLEANUP_JOB_SECRET",
  "CRON_SECRET",
  "STORAGE_SECRET_KEY",
] as const;

type ExistingRecord = { id: string } | null;
type SuperAdminRole = { id: string; isActive: boolean } | null;

export type BootstrapSuperAdminInput = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
};

type ValidatedBootstrapSuperAdminInput = {
  name: string;
  email: string;
  password: string;
};

export type BootstrapSuperAdminResult = {
  id: string;
  email: string;
};

export type BootstrapAdminErrorCode =
  | "INVALID_NAME"
  | "INVALID_EMAIL"
  | "INVALID_PASSWORD"
  | "PASSWORD_MISMATCH"
  | "ROLE_MISSING"
  | "ROLE_INACTIVE"
  | "ACTIVE_SUPER_ADMIN_EXISTS"
  | "EMAIL_EXISTS"
  | "INTERACTIVE_TERMINAL_REQUIRED"
  | "TRANSACTION_CONFLICT"
  | "TRANSACTION_FAILED";

export type SafeBootstrapErrorDiagnostic = {
  errorType: string;
  applicationCode?: BootstrapAdminErrorCode;
  prismaCode?: string;
  message: string;
};

export class BootstrapAdminError extends Error {
  constructor(
    message: string,
    public readonly code: BootstrapAdminErrorCode,
    public readonly underlyingError?: unknown,
  ) {
    super(message);
    this.name = "BootstrapAdminError";
  }
}

export function getSafeBootstrapErrorDiagnostic(
  error: unknown,
): SafeBootstrapErrorDiagnostic {
  const source =
    error instanceof BootstrapAdminError && error.underlyingError
      ? error.underlyingError
      : error;
  const sourceMessage =
    source instanceof Error
      ? source.message
      : error instanceof Error
        ? error.message
        : "Bootstrap failed. No account was created.";

  return {
    errorType: getSafeErrorType(source),
    applicationCode:
      error instanceof BootstrapAdminError ? error.code : undefined,
    prismaCode: getPrismaErrorCode(source),
    message: sanitizeBootstrapErrorMessage(sourceMessage),
  };
}

export function sanitizeBootstrapErrorMessage(message: string): string {
  let sanitizedMessage = message;

  for (const key of SENSITIVE_ENVIRONMENT_KEYS) {
    const value = process.env[key];
    if (value) {
      sanitizedMessage = sanitizedMessage.split(value).join("[REDACTED]");
    }
  }

  sanitizedMessage = sanitizedMessage
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[REDACTED_DATABASE_URL]")
    .replace(/\$argon2(?:id|i|d)\$[^\s"'`]+/g, "[REDACTED_PASSWORD_HASH]")
    .trim();

  return sanitizedMessage || "Bootstrap failed. No account was created.";
}

export function validateBootstrapSuperAdminInput(
  input: BootstrapSuperAdminInput,
): ValidatedBootstrapSuperAdminInput {
  const name = input.name.trim();

  if (!name) {
    throw new BootstrapAdminError("Name is required.", "INVALID_NAME");
  }

  let email: string;
  try {
    email = validateEmail(input.email);
  } catch (error) {
    if (error instanceof EmailValidationError) {
      throw new BootstrapAdminError(error.message, "INVALID_EMAIL");
    }
    throw error;
  }

  try {
    validatePassword(input.password);
  } catch (error) {
    if (error instanceof PasswordValidationError) {
      throw new BootstrapAdminError(error.message, "INVALID_PASSWORD");
    }
    throw error;
  }

  if (input.password !== input.confirmPassword) {
    throw new BootstrapAdminError(
      "Password and confirmation must match.",
      "PASSWORD_MISMATCH",
    );
  }

  return {
    name,
    email,
    password: input.password,
  };
}

export function assertSuperAdminRole(
  role: SuperAdminRole,
): asserts role is NonNullable<SuperAdminRole> {
  if (!role) {
    throw new BootstrapAdminError(
      "The seeded SUPER_ADMIN role is missing. Run the approved seed before bootstrap.",
      "ROLE_MISSING",
    );
  }

  if (!role.isActive) {
    throw new BootstrapAdminError(
      "The seeded SUPER_ADMIN role is inactive. Bootstrap cannot continue.",
      "ROLE_INACTIVE",
    );
  }
}

export function assertNoActiveSuperAdmin(existingUser: ExistingRecord): void {
  if (existingUser) {
    throw new BootstrapAdminError(
      "An active Super Admin already exists. Bootstrap is not available.",
      "ACTIVE_SUPER_ADMIN_EXISTS",
    );
  }
}

export function assertEmailAvailable(existingUser: ExistingRecord): void {
  if (existingUser) {
    throw new BootstrapAdminError(
      "A user with that email already exists. Bootstrap did not make any changes.",
      "EMAIL_EXISTS",
    );
  }
}

export async function checkSuperAdminBootstrapAvailability(
  prisma: PrismaClient,
): Promise<void> {
  const role = await prisma.role.findUnique({
    where: { name: SUPER_ADMIN_ROLE_NAME },
    select: { id: true, isActive: true },
  });
  assertSuperAdminRole(role);

  const existingActiveSuperAdmin = await prisma.user.findFirst({
    where: {
      isActive: true,
      userRoles: {
        some: {
          roleId: role.id,
        },
      },
    },
    select: { id: true },
  });
  assertNoActiveSuperAdmin(existingActiveSuperAdmin);
}

export async function createInitialSuperAdmin(
  prisma: PrismaClient,
  input: BootstrapSuperAdminInput,
): Promise<BootstrapSuperAdminResult> {
  const validatedInput = validateBootstrapSuperAdminInput(input);
  const passwordHash = await hashPassword(validatedInput.password);

  for (let attempt = 1; attempt <= BOOTSTRAP_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (transaction) => {
          await transaction.$executeRaw`
            SELECT pg_advisory_xact_lock(${SUPER_ADMIN_STATE_LOCK_ID})
          `;

          const role = await transaction.role.findUnique({
            where: { name: SUPER_ADMIN_ROLE_NAME },
            select: { id: true, isActive: true },
          });
          assertSuperAdminRole(role);

          const existingActiveSuperAdmin = await transaction.user.findFirst({
            where: {
              isActive: true,
              userRoles: {
                some: {
                  roleId: role.id,
                },
              },
            },
            select: { id: true },
          });
          assertNoActiveSuperAdmin(existingActiveSuperAdmin);

          const existingEmail = await transaction.user.findUnique({
            where: { email: validatedInput.email },
            select: { id: true },
          });
          assertEmailAvailable(existingEmail);

          const user = await transaction.user.create({
            data: {
              name: validatedInput.name,
              email: validatedInput.email,
              passwordHash,
              isActive: true,
              mustChangePassword: false,
              failedLoginAttempts: 0,
            },
            select: { id: true, email: true },
          });

          await transaction.userRole.create({
            data: {
              userId: user.id,
              roleId: role.id,
              assignedById: null,
            },
          });

          await transaction.auditLog.create({
            data: {
              action: "SUPER_ADMIN_BOOTSTRAPPED",
              entityType: "User",
              entityId: user.id,
              entityLabel: user.email,
              actorId: null,
              metadata: {
                source: "bootstrap-admin",
              },
            },
          });

          return user;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 15_000,
        },
      );
    } catch (error) {
      if (error instanceof BootstrapAdminError) {
        throw error;
      }

      if (isUniqueConstraintError(error)) {
        throw new BootstrapAdminError(
          "A user with that email already exists. Bootstrap did not make any changes.",
          "EMAIL_EXISTS",
          error,
        );
      }

      if (isSerializationConflict(error)) {
        if (attempt < BOOTSTRAP_TRANSACTION_ATTEMPTS) {
          continue;
        }

        throw new BootstrapAdminError(
          "Bootstrap could not complete safely because of concurrent activity. Please try again.",
          "TRANSACTION_CONFLICT",
          error,
        );
      }

      throw new BootstrapAdminError(
        "Bootstrap failed. No account was created.",
        "TRANSACTION_FAILED",
        error,
      );
    }
  }

  throw new BootstrapAdminError(
    "Bootstrap could not complete safely. Please try again.",
    "TRANSACTION_CONFLICT",
  );
}

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function getSafeErrorType(error: unknown): string {
  const candidate =
    error instanceof Error ? error.name || error.constructor.name : "UnknownError";

  return /^[A-Za-z0-9_$.-]+$/.test(candidate) ? candidate : "UnknownError";
}

function getPrismaErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const record = error as Record<string, unknown>;
  const candidate =
    typeof record.code === "string"
      ? record.code
      : typeof record.errorCode === "string"
        ? record.errorCode
        : undefined;

  return candidate && /^P\d{4}$/.test(candidate) ? candidate : undefined;
}

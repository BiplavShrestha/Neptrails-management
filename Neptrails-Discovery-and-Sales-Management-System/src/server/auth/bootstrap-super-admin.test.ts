import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import {
  assertEmailAvailable,
  assertNoActiveSuperAdmin,
  assertSuperAdminRole,
  BootstrapAdminError,
  createInitialSuperAdmin,
  getSafeBootstrapErrorDiagnostic,
  sanitizeBootstrapErrorMessage,
  validateBootstrapSuperAdminInput,
} from "./bootstrap-super-admin";
import { normalizeEmail, validateEmail } from "./email";
import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  validatePassword,
  verifyPassword,
} from "./password";

test("normalizes and validates email", () => {
  assert.equal(normalizeEmail("  Admin@Example.COM  "), "admin@example.com");
  assert.equal(validateEmail("  Admin@Example.COM  "), "admin@example.com");
  assert.throws(() => validateEmail("invalid"));
});

test("enforces the minimum password length and uses Argon2id", async () => {
  assert.throws(() => validatePassword("x".repeat(MIN_PASSWORD_LENGTH - 1)));

  const password = "x".repeat(MIN_PASSWORD_LENGTH);
  const passwordHash = await hashPassword(password);

  assert.match(passwordHash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(passwordHash, password), true);
  assert.equal(await verifyPassword(passwordHash, `${password}x`), false);
});

test("rejects a password confirmation mismatch", () => {
  assert.throws(
    () =>
      validateBootstrapSuperAdminInput({
        name: "Administrator",
        email: "admin@example.com",
        password: "x".repeat(MIN_PASSWORD_LENGTH),
        confirmPassword: "y".repeat(MIN_PASSWORD_LENGTH),
      }),
    (error: unknown) =>
      error instanceof BootstrapAdminError &&
      error.code === "PASSWORD_MISMATCH",
  );
});

test("rejects missing and inactive SUPER_ADMIN roles", () => {
  assert.throws(
    () => assertSuperAdminRole(null),
    (error: unknown) =>
      error instanceof BootstrapAdminError && error.code === "ROLE_MISSING",
  );
  assert.throws(
    () => assertSuperAdminRole({ id: "role-id", isActive: false }),
    (error: unknown) =>
      error instanceof BootstrapAdminError && error.code === "ROLE_INACTIVE",
  );
});

test("rejects an existing active Super Admin", () => {
  assert.throws(
    () => assertNoActiveSuperAdmin({ id: "user-id" }),
    (error: unknown) =>
      error instanceof BootstrapAdminError &&
      error.code === "ACTIVE_SUPER_ADMIN_EXISTS",
  );
});

test("rejects an existing normalized email", () => {
  assert.throws(
    () => assertEmailAvailable({ id: "user-id" }),
    (error: unknown) =>
      error instanceof BootstrapAdminError && error.code === "EMAIL_EXISTS",
  );
});

test("creates the User, UserRole, and AuditLog in one serializable transaction", async () => {
  const calls: string[] = [];
  const password = "x".repeat(MIN_PASSWORD_LENGTH);
  let createdUserData: Record<string, unknown> | undefined;
  let createdAuditData: Record<string, unknown> | undefined;

  const transaction = {
    $executeRaw: async () => {
      calls.push("lock");
      return 1;
    },
    role: {
      findUnique: async () => {
        calls.push("role");
        return { id: "role-id", isActive: true };
      },
    },
    user: {
      findFirst: async () => {
        calls.push("active-super-admin");
        return null;
      },
      findUnique: async () => {
        calls.push("email");
        return null;
      },
      create: async (arguments_: { data: Record<string, unknown> }) => {
        calls.push("user");
        createdUserData = arguments_.data;
        return { id: "user-id", email: arguments_.data.email as string };
      },
    },
    userRole: {
      create: async () => {
        calls.push("user-role");
        return { id: "user-role-id" };
      },
    },
    auditLog: {
      create: async (arguments_: { data: Record<string, unknown> }) => {
        calls.push("audit-log");
        createdAuditData = arguments_.data;
        return { id: "audit-id" };
      },
    },
  };

  const prisma = {
    $transaction: async (
      callback: (client: typeof transaction) => Promise<unknown>,
      options: { isolationLevel?: string },
    ) => {
      assert.equal(options.isolationLevel, "Serializable");
      return callback(transaction);
    },
  } as unknown as PrismaClient;

  const result = await createInitialSuperAdmin(prisma, {
    name: "  Administrator  ",
    email: "  Admin@Example.COM  ",
    password,
    confirmPassword: password,
  });

  assert.deepEqual(result, {
    id: "user-id",
    email: "admin@example.com",
  });
  assert.deepEqual(calls, [
    "lock",
    "role",
    "active-super-admin",
    "email",
    "user",
    "user-role",
    "audit-log",
  ]);
  assert.equal(createdUserData?.name, "Administrator");
  assert.equal(createdUserData?.email, "admin@example.com");
  assert.notEqual(createdUserData?.passwordHash, password);
  assert.match(String(createdUserData?.passwordHash), /^\$argon2id\$/);
  assert.equal("password" in (createdUserData ?? {}), false);
  assert.deepEqual(createdAuditData?.metadata, {
    source: "bootstrap-admin",
  });
  assert.equal(JSON.stringify(createdAuditData).includes("password"), false);
});

test("sanitizes database URLs, database passwords, and password hashes", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalDatabasePassword = process.env.POSTGRES_PASSWORD;
  process.env.DATABASE_URL =
    "postgresql://user:database-secret@127.0.0.1:55432/example";
  process.env.POSTGRES_PASSWORD = "database-secret";

  try {
    const sanitized = sanitizeBootstrapErrorMessage(
      "Connection postgresql://user:database-secret@127.0.0.1:55432/example failed for database-secret with $argon2id$v=19$m=1,t=1,p=1$hash",
    );

    assert.equal(sanitized.includes("database-secret"), false);
    assert.equal(sanitized.includes("postgresql://"), false);
    assert.equal(sanitized.includes("$argon2id$"), false);
  } finally {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    if (originalDatabasePassword === undefined) {
      delete process.env.POSTGRES_PASSWORD;
    } else {
      process.env.POSTGRES_PASSWORD = originalDatabasePassword;
    }
  }
});

test("preserves safe Prisma diagnostics through a bootstrap failure", () => {
  const prismaError = Object.assign(
    new Error("Raw query failed without secret values."),
    {
      name: "PrismaClientKnownRequestError",
      code: "P2010",
    },
  );
  const bootstrapError = new BootstrapAdminError(
    "Bootstrap failed. No account was created.",
    "TRANSACTION_FAILED",
    prismaError,
  );

  assert.deepEqual(getSafeBootstrapErrorDiagnostic(bootstrapError), {
    errorType: "PrismaClientKnownRequestError",
    applicationCode: "TRANSACTION_FAILED",
    prismaCode: "P2010",
    message: "Raw query failed without secret values.",
  });
});

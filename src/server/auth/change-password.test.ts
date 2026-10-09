import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { changePassword } from "./change-password";
import { AuthError } from "./errors";
import { requireSameOrigin } from "./origin";
import { hashPassword, verifyPassword } from "./password";

const NOW = new Date("2026-10-05T12:00:00.000Z");
const OLD_PASSWORD = "old-password-value";
const NEW_PASSWORD = "new-password-value";
const CURRENT_SESSION_ID = "session-current";

type FakeUser = {
  id: string;
  email: string;
  isActive: boolean;
  passwordHash: string;
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
};

type FakeSession = {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
};

class FakePasswordChangeDatabase {
  users: FakeUser[];
  sessions: FakeSession[];
  auditLogs: Array<Record<string, unknown>> = [];
  transactionOptions: Record<string, unknown> | undefined;
  transactionCount = 0;
  failAudit = false;

  readonly client: PrismaClient;

  constructor(options: { passwordHash?: string; mustChangePassword?: boolean } = {}) {
    this.users = [
      {
        id: "user-1",
        email: "admin@example.com",
        isActive: true,
        passwordHash: options.passwordHash ?? "old-hash",
        passwordChangedAt: null,
        mustChangePassword: options.mustChangePassword ?? true,
        failedLoginAttempts: 3,
        lockedUntil: new Date(NOW.getTime() - 60_000),
      },
      {
        id: "user-2",
        email: "another@example.com",
        isActive: true,
        passwordHash: "another-hash",
        passwordChangedAt: null,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    ];
    this.sessions = [
      {
        id: CURRENT_SESSION_ID,
        userId: "user-1",
        expiresAt: new Date(NOW.getTime() + 60 * 60 * 1_000),
        revokedAt: null,
      },
      {
        id: "session-other-active",
        userId: "user-1",
        expiresAt: new Date(NOW.getTime() + 60 * 60 * 1_000),
        revokedAt: null,
      },
      {
        id: "session-already-revoked",
        userId: "user-1",
        expiresAt: new Date(NOW.getTime() + 60 * 60 * 1_000),
        revokedAt: new Date(NOW.getTime() - 120_000),
      },
      {
        id: "session-expired",
        userId: "user-1",
        expiresAt: new Date(NOW.getTime() - 1_000),
        revokedAt: null,
      },
      {
        id: "session-another-user",
        userId: "user-2",
        expiresAt: new Date(NOW.getTime() + 60 * 60 * 1_000),
        revokedAt: null,
      },
    ];

    const transaction = {
      session: {
        findUnique: async (arguments_: { where: { id: string } }) => {
          const session = this.sessions.find(
            (candidate) => candidate.id === arguments_.where.id,
          );
          if (!session) {
            return null;
          }
          const user = this.users.find(
            (candidate) => candidate.id === session.userId,
          );
          return user ? { ...session, user } : null;
        },
        updateMany: async (arguments_: {
          where: {
            userId: string;
            id: { not: string };
            revokedAt: null;
            expiresAt: { gt: Date };
          };
          data: { revokedAt: Date };
        }) => {
          const matches = this.sessions.filter(
            (session) =>
              session.userId === arguments_.where.userId &&
              session.id !== arguments_.where.id.not &&
              session.revokedAt === arguments_.where.revokedAt &&
              session.expiresAt.getTime() >
                arguments_.where.expiresAt.gt.getTime(),
          );
          matches.forEach((session) => {
            session.revokedAt = arguments_.data.revokedAt;
          });
          return { count: matches.length };
        },
      },
      user: {
        update: async (arguments_: {
          where: { id: string };
          data: Partial<FakeUser>;
        }) => {
          const user = this.users.find(
            (candidate) => candidate.id === arguments_.where.id,
          );
          if (!user) {
            throw new Error("Fake user not found.");
          }
          Object.assign(user, arguments_.data);
          return { id: user.id };
        },
      },
      auditLog: {
        create: async (arguments_: { data: Record<string, unknown> }) => {
          if (this.failAudit) {
            throw new Error("Simulated audit failure.");
          }
          this.auditLogs.push(arguments_.data);
          return { id: `audit-${this.auditLogs.length}` };
        },
      },
    };

    this.client = {
      $transaction: async (
        callback: (client: typeof transaction) => Promise<unknown>,
        transactionOptions?: Record<string, unknown>,
      ) => {
        this.transactionCount += 1;
        this.transactionOptions = transactionOptions;
        const snapshot = this.snapshot();

        try {
          return await callback(transaction);
        } catch (error) {
          this.restore(snapshot);
          throw error;
        }
      },
    } as unknown as PrismaClient;
  }

  private snapshot() {
    return {
      users: this.users.map(cloneUser),
      sessions: this.sessions.map(cloneSession),
      auditLogs: structuredClone(this.auditLogs),
    };
  }

  private restore(snapshot: ReturnType<FakePasswordChangeDatabase["snapshot"]>) {
    this.users = snapshot.users;
    this.sessions = snapshot.sessions;
    this.auditLogs = snapshot.auditLogs;
  }
}

function cloneUser(user: FakeUser): FakeUser {
  return {
    ...user,
    passwordChangedAt: user.passwordChangedAt
      ? new Date(user.passwordChangedAt)
      : null,
    lockedUntil: user.lockedUntil ? new Date(user.lockedUntil) : null,
  };
}

function cloneSession(session: FakeSession): FakeSession {
  return {
    ...session,
    expiresAt: new Date(session.expiresAt),
    revokedAt: session.revokedAt ? new Date(session.revokedAt) : null,
  };
}

async function expectAuthError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

const fastDependencies = {
  now: () => NOW,
  verifyPassword: async (hash: string, password: string) =>
    hash === "old-hash" && password === OLD_PASSWORD,
  hashPassword: async (password: string) => `new-hash:${password.length}`,
};

test("missing, expired, revoked, and inactive-user sessions are rejected", async () => {
  const missing = new FakePasswordChangeDatabase();
  await expectAuthError(
    changePassword(
      missing.client,
      "missing-session",
      { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "NOT_AUTHENTICATED",
  );

  const expired = new FakePasswordChangeDatabase();
  expired.sessions[0]!.expiresAt = new Date(NOW.getTime() - 1);
  await expectAuthError(
    changePassword(
      expired.client,
      CURRENT_SESSION_ID,
      { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "NOT_AUTHENTICATED",
  );

  const revoked = new FakePasswordChangeDatabase();
  revoked.sessions[0]!.revokedAt = NOW;
  await expectAuthError(
    changePassword(
      revoked.client,
      CURRENT_SESSION_ID,
      { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "NOT_AUTHENTICATED",
  );

  const inactive = new FakePasswordChangeDatabase();
  inactive.users[0]!.isActive = false;
  await expectAuthError(
    changePassword(
      inactive.client,
      CURRENT_SESSION_ID,
      { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "NOT_AUTHENTICATED",
  );
});

test("incorrect current password makes no state changes", async () => {
  const database = new FakePasswordChangeDatabase();
  const before = JSON.stringify({
    users: database.users,
    sessions: database.sessions,
    auditLogs: database.auditLogs,
  });

  await expectAuthError(
    changePassword(
      database.client,
      CURRENT_SESSION_ID,
      { currentPassword: "incorrect-password", newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "INVALID_CURRENT_PASSWORD",
  );

  assert.equal(
    JSON.stringify({
      users: database.users,
      sessions: database.sessions,
      auditLogs: database.auditLogs,
    }),
    before,
  );
});

test("short new password is rejected before opening a transaction", async () => {
  const database = new FakePasswordChangeDatabase();

  await expectAuthError(
    changePassword(
      database.client,
      CURRENT_SESSION_ID,
      { currentPassword: OLD_PASSWORD, newPassword: "too-short" },
      fastDependencies,
    ),
    "VALIDATION_ERROR",
  );

  assert.equal(database.transactionCount, 0);
});

test("valid forced password change uses Argon2id and updates security state", async () => {
  const oldPasswordHash = await hashPassword(OLD_PASSWORD);
  const database = new FakePasswordChangeDatabase({
    passwordHash: oldPasswordHash,
    mustChangePassword: true,
  });

  const result = await changePassword(
    database.client,
    CURRENT_SESSION_ID,
    { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
    { now: () => NOW },
  );
  const user = database.users[0]!;

  assert.deepEqual(result, {
    success: true,
    mustChangePassword: false,
  });
  assert.notEqual(user.passwordHash, oldPasswordHash);
  assert.match(user.passwordHash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(user.passwordHash, NEW_PASSWORD), true);
  assert.equal(await verifyPassword(user.passwordHash, OLD_PASSWORD), false);
  assert.deepEqual(user.passwordChangedAt, NOW);
  assert.equal(user.mustChangePassword, false);
  assert.equal(user.failedLoginAttempts, 3);
  assert.deepEqual(user.lockedUntil, new Date(NOW.getTime() - 60_000));
  assert.equal(database.transactionOptions?.isolationLevel, "Serializable");
});

test("current session stays active while only other active same-user sessions are revoked", async () => {
  const database = new FakePasswordChangeDatabase();
  const priorRevocation = database.sessions[2]!.revokedAt;
  const rowCount = database.sessions.length;

  await changePassword(
    database.client,
    CURRENT_SESSION_ID,
    { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
    fastDependencies,
  );

  assert.equal(database.sessions[0]?.revokedAt, null);
  assert.deepEqual(database.sessions[1]?.revokedAt, NOW);
  assert.deepEqual(database.sessions[2]?.revokedAt, priorRevocation);
  assert.equal(database.sessions[3]?.revokedAt, null);
  assert.equal(database.sessions[4]?.revokedAt, null);
  assert.equal(database.sessions.length, rowCount);
});

test("voluntary password change clears no unrelated account state", async () => {
  const database = new FakePasswordChangeDatabase({
    mustChangePassword: false,
  });

  await changePassword(
    database.client,
    CURRENT_SESSION_ID,
    { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
    fastDependencies,
  );

  assert.equal(database.users[0]?.mustChangePassword, false);
  assert.equal(database.users[0]?.email, "admin@example.com");
  assert.equal(database.users[0]?.isActive, true);
  assert.equal(database.users[1]?.passwordHash, "another-hash");
});

test("successful audit contains no password, hash, or token material", async () => {
  const database = new FakePasswordChangeDatabase();

  const result = await changePassword(
    database.client,
    CURRENT_SESSION_ID,
    { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
    fastDependencies,
  );
  const audit = database.auditLogs[0];
  const serializedAudit = JSON.stringify(audit);
  const serializedResponse = JSON.stringify(result);

  assert.deepEqual(audit, {
    actorId: "user-1",
    action: "PASSWORD_CHANGED",
    entityType: "User",
    entityId: "user-1",
    entityLabel: "admin@example.com",
    metadata: { source: "self-service" },
  });
  for (const secret of [
    OLD_PASSWORD,
    NEW_PASSWORD,
    "old-hash",
    CURRENT_SESSION_ID,
    "passwordHash",
    "tokenHash",
  ]) {
    assert.equal(serializedAudit.includes(secret), false);
    assert.equal(serializedResponse.includes(secret), false);
  }
});

test("audit failure rolls back the password and all session revocations", async () => {
  const database = new FakePasswordChangeDatabase();
  database.failAudit = true;
  const before = JSON.stringify({
    users: database.users,
    sessions: database.sessions,
    auditLogs: database.auditLogs,
  });

  await expectAuthError(
    changePassword(
      database.client,
      CURRENT_SESSION_ID,
      { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      fastDependencies,
    ),
    "AUTHENTICATION_UNAVAILABLE",
  );

  assert.equal(
    JSON.stringify({
      users: database.users,
      sessions: database.sessions,
      auditLogs: database.auditLogs,
    }),
    before,
  );
});

test("password-change requests enforce the existing same-origin policy", () => {
  assert.doesNotThrow(() =>
    requireSameOrigin(
      new Request("http://localhost:3000/api/auth/change-password", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    ),
  );
  assert.throws(
    () =>
      requireSameOrigin(
        new Request("http://localhost:3000/api/auth/change-password", {
          method: "POST",
          headers: { origin: "https://attacker.example" },
        }),
      ),
    (error: unknown) =>
      error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
});

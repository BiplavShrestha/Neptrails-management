import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "./current-user";
import {
  clearSessionCookie,
  getSessionCookieOptions,
  setSessionCookie,
} from "./cookies";
import {
  AUTH_LOCK_DURATION_SECONDS,
  AUTH_MAX_FAILED_ATTEMPTS,
  SESSION_MAX_AGE_SECONDS,
} from "./config";
import { AuthError } from "./errors";
import { loginWithPassword } from "./login";
import { logoutSession } from "./logout";
import { requireSameOrigin } from "./origin";
import { type AuthUserRecord, toAuthUser } from "./permissions";
import {
  createSession,
  getSessionFromToken,
  hashSessionToken,
} from "./session";

const NOW = new Date("2026-10-05T12:00:00.000Z");
const CORRECT_PASSWORD = "correct-password-value";
const STORED_PASSWORD_HASH = "stored-password-hash";
const DUMMY_PASSWORD_HASH = "dummy-password-hash";

type FakeRole = {
  id: string;
  name: string;
  isActive: boolean;
  rolePermissions: Array<{ permission: { key: string } }>;
};

type FakeUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  userRoles: Array<{ role: FakeRole }>;
};

type FakeSession = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  user: FakeUser;
  ipAddress?: string;
  userAgent?: string;
};

class FakeAuthDatabase {
  userRecord: FakeUser | null;
  sessions: FakeSession[] = [];
  auditLogs: Array<Record<string, unknown>> = [];
  lastLookupEmail: string | undefined;
  transactionOptions: Record<string, unknown> | undefined;

  readonly client: PrismaClient;

  constructor(user: FakeUser | null = makeUser()) {
    this.userRecord = user;

    const transaction = {
      user: {
        findUnique: async (arguments_: { where: { email: string } }) => {
          this.lastLookupEmail = arguments_.where.email;
          return this.userRecord?.email === arguments_.where.email
            ? this.userRecord
            : null;
        },
        update: async (arguments_: {
          where: { id: string };
          data: Partial<FakeUser>;
        }) => {
          if (!this.userRecord || this.userRecord.id !== arguments_.where.id) {
            throw new Error("Fake user not found.");
          }
          Object.assign(this.userRecord, arguments_.data);
          return { id: this.userRecord.id };
        },
      },
      session: {
        create: async (arguments_: {
          data: Omit<FakeSession, "id" | "revokedAt" | "user">;
        }) => {
          if (!this.userRecord) {
            throw new Error("Fake user not found.");
          }
          const session: FakeSession = {
            ...arguments_.data,
            id: `session-${this.sessions.length + 1}`,
            revokedAt: null,
            user: this.userRecord,
          };
          this.sessions.push(session);
          return { id: session.id };
        },
        findUnique: async (arguments_: {
          where: { tokenHash?: string; id?: string };
        }) =>
          this.sessions.find(
            (session) =>
              session.tokenHash === arguments_.where.tokenHash ||
              session.id === arguments_.where.id,
          ) ?? null,
        update: async (arguments_: {
          where: { id: string };
          data: Partial<FakeSession>;
        }) => {
          const session = this.sessions.find(
            (candidate) => candidate.id === arguments_.where.id,
          );
          if (!session) {
            throw new Error("Fake session not found.");
          }
          Object.assign(session, arguments_.data);
          return { id: session.id };
        },
        updateMany: async (arguments_: {
          where: { id?: string; userId?: string; revokedAt?: null };
          data: Partial<FakeSession>;
        }) => {
          const matching = this.sessions.filter(
            (session) =>
              (arguments_.where.id === undefined ||
                session.id === arguments_.where.id) &&
              (arguments_.where.userId === undefined ||
                session.userId === arguments_.where.userId) &&
              (arguments_.where.revokedAt === undefined ||
                session.revokedAt === arguments_.where.revokedAt),
          );
          matching.forEach((session) => Object.assign(session, arguments_.data));
          return { count: matching.length };
        },
      },
      auditLog: {
        create: async (arguments_: { data: Record<string, unknown> }) => {
          this.auditLogs.push(arguments_.data);
          return { id: `audit-${this.auditLogs.length}` };
        },
      },
    };

    this.client = {
      ...transaction,
      $transaction: async (
        callback: (client: typeof transaction) => Promise<unknown>,
        options?: Record<string, unknown>,
      ) => {
        this.transactionOptions = options;
        return callback(transaction);
      },
    } as unknown as PrismaClient;
  }
}

function makeRole(
  name: string,
  isActive: boolean,
  permissions: string[],
): FakeRole {
  return {
    id: `role-${name}`,
    name,
    isActive,
    rolePermissions: permissions.map((key) => ({ permission: { key } })),
  };
}

function makeUser(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    id: "user-1",
    name: "Test Administrator",
    email: "admin@example.com",
    phone: null,
    passwordHash: STORED_PASSWORD_HASH,
    isActive: true,
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    userRoles: [
      {
        role: makeRole("ADMIN", true, ["DISCOVERY_VIEW", "USER_VIEW"]),
      },
    ],
    ...overrides,
  };
}

function passwordVerifier(hash: string, password: string): Promise<boolean> {
  return Promise.resolve(
    hash === STORED_PASSWORD_HASH && password === CORRECT_PASSWORD,
  );
}

async function login(
  database: FakeAuthDatabase,
  password: string,
  email = "admin@example.com",
  now = NOW,
) {
  return loginWithPassword(
    database.client,
    { email, password },
    { userAgent: "Authentication test" },
    {
      now: () => now,
      verifyPassword: passwordVerifier,
      dummyPasswordHash: DUMMY_PASSWORD_HASH,
    },
  );
}

async function expectInvalidCredentials(promise: Promise<unknown>) {
  await assert.rejects(
    promise,
    (error: unknown) =>
      error instanceof AuthError &&
      error.code === "INVALID_CREDENTIALS" &&
      error.message === "Invalid email or password.",
  );
}

test("login normalizes email and completes the successful verification path", async () => {
  const database = new FakeAuthDatabase();
  const result = await login(
    database,
    CORRECT_PASSWORD,
    "  Admin@Example.COM  ",
  );

  assert.equal(database.lastLookupEmail, "admin@example.com");
  assert.equal(result.user.email, "admin@example.com");
  assert.equal(database.userRecord?.failedLoginAttempts, 0);
  assert.equal(database.userRecord?.lockedUntil, null);
  assert.deepEqual(database.userRecord?.lastLoginAt, NOW);
  assert.equal(database.sessions.length, 1);
  assert.equal(database.auditLogs[0]?.action, "AUTH_LOGIN_SUCCEEDED");
  assert.equal(database.transactionOptions?.isolationLevel, "Serializable");
});

test("invalid password returns the generic error and increments safely", async () => {
  const database = new FakeAuthDatabase();

  await expectInvalidCredentials(login(database, "incorrect-password"));

  assert.equal(database.userRecord?.failedLoginAttempts, 1);
  assert.equal(database.sessions.length, 0);
  assert.equal(database.auditLogs.length, 0);
});

test("nonexistent and disabled users return the same generic error", async () => {
  const missingUserDatabase = new FakeAuthDatabase(null);
  const disabledUserDatabase = new FakeAuthDatabase(
    makeUser({ isActive: false }),
  );

  await expectInvalidCredentials(
    login(missingUserDatabase, "incorrect-password"),
  );
  await expectInvalidCredentials(
    login(disabledUserDatabase, "incorrect-password"),
  );

  assert.equal(disabledUserDatabase.userRecord?.failedLoginAttempts, 0);
  assert.equal(missingUserDatabase.sessions.length, 0);
  assert.equal(disabledUserDatabase.sessions.length, 0);
});

test("the fifth failed login applies a fifteen-minute temporary lock", async () => {
  const database = new FakeAuthDatabase();

  for (let attempt = 1; attempt <= AUTH_MAX_FAILED_ATTEMPTS; attempt += 1) {
    await expectInvalidCredentials(login(database, "incorrect-password"));
  }

  assert.equal(
    database.userRecord?.failedLoginAttempts,
    AUTH_MAX_FAILED_ATTEMPTS,
  );
  assert.deepEqual(
    database.userRecord?.lockedUntil,
    new Date(NOW.getTime() + AUTH_LOCK_DURATION_SECONDS * 1_000),
  );
});

test("a locked user cannot authenticate even with the correct password", async () => {
  const database = new FakeAuthDatabase(
    makeUser({
      failedLoginAttempts: AUTH_MAX_FAILED_ATTEMPTS,
      lockedUntil: new Date(NOW.getTime() + AUTH_LOCK_DURATION_SECONDS * 1_000),
    }),
  );

  await expectInvalidCredentials(login(database, CORRECT_PASSWORD));

  assert.equal(database.sessions.length, 0);
  assert.equal(
    database.userRecord?.failedLoginAttempts,
    AUTH_MAX_FAILED_ATTEMPTS,
  );
});

test("an expired lock permits a fresh attempt instead of immediately relocking", async () => {
  const database = new FakeAuthDatabase(
    makeUser({
      failedLoginAttempts: AUTH_MAX_FAILED_ATTEMPTS,
      lockedUntil: new Date(NOW.getTime() - 1_000),
    }),
  );

  await expectInvalidCredentials(login(database, "incorrect-password"));

  assert.equal(database.userRecord?.failedLoginAttempts, 1);
  assert.equal(database.userRecord?.lockedUntil, null);
});

test("successful login clears prior failure and lock state", async () => {
  const database = new FakeAuthDatabase(
    makeUser({
      failedLoginAttempts: 4,
      lockedUntil: new Date(NOW.getTime() - 1_000),
    }),
  );

  await login(database, CORRECT_PASSWORD);

  assert.equal(database.userRecord?.failedLoginAttempts, 0);
  assert.equal(database.userRecord?.lockedUntil, null);
});

test("session creation stores only a hash of the opaque raw token", async () => {
  const database = new FakeAuthDatabase();
  const session = await createSession(
    "user-1",
    { userAgent: "Session test" },
    database.client,
    NOW,
  );

  assert.notEqual(session.rawToken, session.tokenHash);
  assert.equal(session.tokenHash, hashSessionToken(session.rawToken));
  assert.equal(database.sessions[0]?.tokenHash, session.tokenHash);
  assert.equal(database.sessions[0]?.tokenHash.includes(session.rawToken), false);
  assert.deepEqual(
    session.expiresAt,
    new Date(NOW.getTime() + SESSION_MAX_AGE_SECONDS * 1_000),
  );
});

test("valid session authentication returns only the safe user context", async () => {
  const database = new FakeAuthDatabase();
  const created = await createSession("user-1", {}, database.client, NOW);
  const session = await getSessionFromToken(
    created.rawToken,
    database.client,
    NOW,
  );

  assert.equal(session?.user.id, "user-1");
  assert.deepEqual(session?.user.permissions, ["DISCOVERY_VIEW", "USER_VIEW"]);
  const serialized = JSON.stringify(session?.user);
  assert.equal(serialized.includes("passwordHash"), false);
  assert.equal(serialized.includes("failedLoginAttempts"), false);
  assert.equal(serialized.includes("lockedUntil"), false);
  assert.equal(serialized.includes("tokenHash"), false);
});

test("expired, revoked, and inactive-user sessions are rejected", async () => {
  const expiredDatabase = new FakeAuthDatabase();
  const expired = await createSession("user-1", {}, expiredDatabase.client, NOW);
  assert.equal(
    await getSessionFromToken(
      expired.rawToken,
      expiredDatabase.client,
      new Date(expired.expiresAt.getTime()),
    ),
    null,
  );

  const revokedDatabase = new FakeAuthDatabase();
  const revoked = await createSession("user-1", {}, revokedDatabase.client, NOW);
  revokedDatabase.sessions[0]!.revokedAt = NOW;
  assert.equal(
    await getSessionFromToken(revoked.rawToken, revokedDatabase.client, NOW),
    null,
  );

  const inactiveDatabase = new FakeAuthDatabase();
  const inactive = await createSession("user-1", {}, inactiveDatabase.client, NOW);
  inactiveDatabase.userRecord!.isActive = false;
  assert.equal(
    await getSessionFromToken(inactive.rawToken, inactiveDatabase.client, NOW),
    null,
  );
});

test("active roles contribute a permission union and inactive roles grant none", () => {
  const user = makeUser({
    userRoles: [
      {
        role: makeRole("ROLE_A", true, ["DISCOVERY_VIEW", "USER_VIEW"]),
      },
      {
        role: makeRole("ROLE_B", true, ["USER_VIEW", "AUDIT_VIEW"]),
      },
      {
        role: makeRole("DISABLED_ROLE", false, ["ROLE_MANAGE"]),
      },
    ],
  });

  const safeUser = toAuthUser(user as unknown as AuthUserRecord);

  assert.deepEqual(safeUser.roles.map(({ name }) => name), ["ROLE_A", "ROLE_B"]);
  assert.deepEqual(safeUser.permissions, [
    "AUDIT_VIEW",
    "DISCOVERY_VIEW",
    "USER_VIEW",
  ]);
  assert.equal(safeUser.permissions.includes("ROLE_MANAGE"), false);
});

test("authorization is default-deny and enforces password-change state", () => {
  const user = toAuthUser(makeUser() as unknown as AuthUserRecord);
  assert.doesNotThrow(() => assertPermission(user, "DISCOVERY_VIEW"));
  assert.throws(
    () => assertPermission(user, "ROLE_MANAGE"),
    (error: unknown) =>
      error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );

  const mustChange = { ...user, mustChangePassword: true };
  assert.throws(
    () => assertPasswordChangeState(mustChange),
    (error: unknown) =>
      error instanceof AuthError && error.code === "PASSWORD_CHANGE_REQUIRED",
  );
  assert.doesNotThrow(() =>
    assertPasswordChangeState(mustChange, {
      allowPasswordChangeRequired: true,
    }),
  );
});

test("logout revokes the session, audits once, and remains idempotent", async () => {
  const database = new FakeAuthDatabase();
  const created = await createSession("user-1", {}, database.client, NOW);

  assert.equal(
    await logoutSession(database.client, created.rawToken, NOW),
    true,
  );
  assert.deepEqual(database.sessions[0]?.revokedAt, NOW);
  assert.equal(database.auditLogs[0]?.action, "AUTH_LOGOUT");

  assert.equal(
    await logoutSession(database.client, created.rawToken, NOW),
    false,
  );
  assert.equal(database.auditLogs.length, 1);
});

test("session cookies use HttpOnly, SameSite=Lax, path, expiry, and production Secure", () => {
  const calls: Array<Record<string, unknown>> = [];
  const response = {
    cookies: {
      set(name: string, value: string, options: Record<string, unknown>) {
        calls.push({ name, value, options });
      },
    },
  };

  const expiresAt = new Date(NOW.getTime() + SESSION_MAX_AGE_SECONDS * 1_000);
  setSessionCookie(response, "raw-token", expiresAt);

  assert.deepEqual(calls[0]?.options, {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  assert.equal(getSessionCookieOptions(expiresAt, "production").secure, true);

  clearSessionCookie(response);
  assert.equal((calls[1]?.options as { maxAge?: number }).maxAge, 0);
});

test("state-changing auth requests require an allowed Origin", () => {
  assert.doesNotThrow(() =>
    requireSameOrigin(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      }),
    ),
  );
  assert.throws(
    () =>
      requireSameOrigin(
        new Request("http://localhost:3000/api/auth/login", {
          method: "POST",
          headers: { origin: "https://attacker.example" },
        }),
      ),
    (error: unknown) =>
      error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
  assert.throws(
    () =>
      requireSameOrigin(
        new Request("http://localhost:3000/api/auth/login", {
          method: "POST",
        }),
      ),
    (error: unknown) =>
      error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { POST as createUserRoute } from "@/app/api/users/route";
import { PATCH as updateUserRoute } from "@/app/api/users/[id]/route";
import { POST as disableUserRoute } from "@/app/api/users/[id]/disable/route";
import { POST as enableUserRoute } from "@/app/api/users/[id]/enable/route";
import { POST as resetUserPasswordRoute } from "@/app/api/users/[id]/reset-password/route";
import { PUT as setUserRolesRoute } from "@/app/api/users/[id]/roles/route";
import { AuthError } from "@/server/auth/errors";
import { verifyPassword } from "@/server/auth/password";
import type { AuthUser } from "@/server/auth/types";

import {
  createUser,
  disableUser,
  enableUser,
  listUsers,
  resetUserPassword,
  setUserRoles,
  updateUserProfile,
  type UpdateUserProfileInput,
} from "./user-management";

const NOW = new Date("2026-10-05T12:00:00.000Z");
const TEMPORARY_PASSWORD = "temporary-password-value";
const FAST_PASSWORD_HASH = "isolated-fast-password-hash";

const ROLE_IDS = {
  admin: "role-admin",
  inactive: "role-inactive",
  superAdmin: "role-super-admin",
  viewer: "role-viewer",
} as const;

const USER_PERMISSIONS = [
  "USER_VIEW",
  "USER_CREATE",
  "USER_EDIT",
  "USER_DISABLE",
  "USER_PASSWORD_RESET",
] as const;

type FakeRole = {
  id: string;
  name: string;
  isActive: boolean;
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
  passwordChangedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type FakeUserRole = {
  id: string;
  userId: string;
  roleId: string;
  assignedById: string | null;
};

type FakeSession = {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
};

type TextFilter = {
  contains: string;
  mode?: string;
};

type FakeUserWhere = {
  isActive?: boolean;
  userRoles?: {
    some: {
      roleId?: string;
      role?: {
        name?: string;
        isActive?: boolean;
      };
    };
  };
  OR?: Array<{
    name?: TextFilter;
    email?: TextFilter;
    phone?: TextFilter;
  }>;
};

type UserFindManyArguments = {
  where: FakeUserWhere;
  orderBy:
    | Record<string, "asc" | "desc">
    | Array<Record<string, "asc" | "desc">>;
  skip: number;
  take: number;
};

type RoleFindManyArguments = {
  where: {
    isActive?: boolean;
    id?: { in: string[] };
  };
};

type UserCreateArguments = {
  data: {
    name: string;
    email: string;
    phone: string | null;
    passwordHash: string;
    isActive: boolean;
    mustChangePassword: boolean;
    failedLoginAttempts: number;
    userRoles?: {
      create: Array<{ roleId: string; assignedById: string }>;
    };
  };
};

type UserUpdateArguments = {
  where: { id: string };
  data: Partial<
    Pick<
      FakeUser,
      | "name"
      | "email"
      | "phone"
      | "passwordHash"
      | "isActive"
      | "mustChangePassword"
      | "failedLoginAttempts"
      | "lockedUntil"
      | "passwordChangedAt"
    >
  >;
};

type FakeState = {
  users: FakeUser[];
  roles: FakeRole[];
  userRoles: FakeUserRole[];
  sessions: FakeSession[];
  auditLogs: Array<Record<string, unknown>>;
};

class FakeUserManagementDatabase {
  users: FakeUser[] = [makeUser()];
  roles: FakeRole[] = [
    { id: ROLE_IDS.admin, name: "ADMIN", isActive: true },
    { id: ROLE_IDS.inactive, name: "INACTIVE", isActive: false },
    { id: ROLE_IDS.superAdmin, name: "SUPER_ADMIN", isActive: true },
    { id: ROLE_IDS.viewer, name: "VIEWER", isActive: true },
  ];
  userRoles: FakeUserRole[] = [
    {
      id: "user-role-1",
      userId: "user-target",
      roleId: ROLE_IDS.viewer,
      assignedById: null,
    },
  ];
  sessions: FakeSession[] = [];
  auditLogs: Array<Record<string, unknown>> = [];

  events: string[] = [];
  transactionCount = 0;
  transactionOptions: Record<string, unknown> | undefined;
  failAudit = false;
  actorPermissions: string[] = [...USER_PERMISSIONS, "ROLE_MANAGE"];
  lastFindManyArguments: UserFindManyArguments | undefined;
  private superAdminLockTail: Promise<void> = Promise.resolve();

  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      $executeRaw: async (
        query: TemplateStringsArray,
        ...values: unknown[]
      ): Promise<number> => {
        void query;
        void values;
        this.events.push("lock");
        return 1;
      },
      user: {
        findMany: async (arguments_: UserFindManyArguments) => {
          this.events.push("find-users");
          this.lastFindManyArguments = structuredClone(arguments_);
          const matching = this.filterUsers(arguments_.where);
          const sorted = this.sortUsers(matching, arguments_.orderBy);
          return sorted
            .slice(arguments_.skip, arguments_.skip + arguments_.take)
            .map((user) => this.withRoles(user));
        },
        count: async (arguments_: { where: FakeUserWhere }) => {
          const isSuperAdminCount =
            arguments_.where.userRoles?.some.role?.name === "SUPER_ADMIN";
          this.events.push(
            isSuperAdminCount ? "count-super-admin" : "count-users",
          );
          return this.filterUsers(arguments_.where).length;
        },
        findUnique: async (arguments_: {
          where: { id?: string; email?: string };
        }) => {
          this.events.push("find-user");
          const user = this.users.find(
            (candidate) =>
              (arguments_.where.id !== undefined &&
                candidate.id === arguments_.where.id) ||
              (arguments_.where.email !== undefined &&
                candidate.email === arguments_.where.email),
          );
          if (!user && arguments_.where.id === "user-actor") {
            return this.actorRecord();
          }
          return user ? this.withRoles(user) : null;
        },
        create: async (arguments_: UserCreateArguments) => {
          this.events.push("create-user");
          if (
            this.users.some(
              (candidate) => candidate.email === arguments_.data.email,
            )
          ) {
            throw { code: "P2002" };
          }

          const user = makeUser({
            ...arguments_.data,
            id: `user-${this.users.length + 1}`,
            lockedUntil: null,
            passwordChangedAt: null,
            lastLoginAt: null,
            createdAt: NOW,
            updatedAt: NOW,
          });
          this.users.push(user);

          for (const assignment of arguments_.data.userRoles?.create ?? []) {
            this.userRoles.push({
              id: `user-role-${this.userRoles.length + 1}`,
              userId: user.id,
              roleId: assignment.roleId,
              assignedById: assignment.assignedById,
            });
          }

          return this.withRoles(user);
        },
        update: async (arguments_: UserUpdateArguments) => {
          this.events.push("update-user");
          const user = this.users.find(
            (candidate) => candidate.id === arguments_.where.id,
          );
          if (!user) throw new Error("Fake user not found.");
          if (
            arguments_.data.email &&
            this.users.some(
              (candidate) =>
                candidate.id !== user.id &&
                candidate.email === arguments_.data.email,
            )
          ) {
            throw { code: "P2002" };
          }
          Object.assign(user, arguments_.data, { updatedAt: NOW });
          return this.withRoles(user);
        },
      },
      role: {
        findMany: async (arguments_: RoleFindManyArguments) => {
          this.events.push("find-roles");
          return this.roles
            .filter(
              (role) =>
                (arguments_.where.isActive === undefined ||
                  role.isActive === arguments_.where.isActive) &&
                (arguments_.where.id === undefined ||
                  arguments_.where.id.in.includes(role.id)),
            )
            .map((role) => ({ ...role }))
            .sort((left, right) => left.name.localeCompare(right.name));
        },
      },
      userRole: {
        deleteMany: async (arguments_: {
          where: { userId: string; roleId: { in: string[] } };
        }) => {
          this.events.push("delete-user-roles");
          const before = this.userRoles.length;
          this.userRoles = this.userRoles.filter(
            (assignment) =>
              assignment.userId !== arguments_.where.userId ||
              !arguments_.where.roleId.in.includes(assignment.roleId),
          );
          return { count: before - this.userRoles.length };
        },
        createMany: async (arguments_: {
          data: Array<{
            userId: string;
            roleId: string;
            assignedById: string;
          }>;
        }) => {
          this.events.push("create-user-roles");
          for (const assignment of arguments_.data) {
            if (
              !this.userRoles.some(
                (candidate) =>
                  candidate.userId === assignment.userId &&
                  candidate.roleId === assignment.roleId,
              )
            ) {
              this.userRoles.push({
                id: `user-role-${this.userRoles.length + 1}`,
                ...assignment,
              });
            }
          }
          return { count: arguments_.data.length };
        },
      },
      session: {
        updateMany: async (arguments_: {
          where: {
            userId: string;
            revokedAt: null;
            expiresAt?: { gt: Date };
          };
          data: { revokedAt: Date };
        }) => {
          this.events.push("revoke-sessions");
          const matching = this.sessions.filter(
            (session) =>
              session.userId === arguments_.where.userId &&
              session.revokedAt === null &&
              (arguments_.where.expiresAt === undefined ||
                session.expiresAt.getTime() >
                  arguments_.where.expiresAt.gt.getTime()),
          );
          matching.forEach((session) => {
            session.revokedAt = arguments_.data.revokedAt;
          });
          return { count: matching.length };
        },
      },
      auditLog: {
        create: async (arguments_: { data: Record<string, unknown> }) => {
          this.events.push("create-audit");
          if (this.failAudit) throw new Error("Simulated audit failure.");
          this.auditLogs.push(structuredClone(arguments_.data));
          return { id: `audit-${this.auditLogs.length}` };
        },
      },
    };

    this.client = {
      ...transaction,
      $transaction: async <T>(
        callback: (client: typeof transaction) => Promise<T>,
        options?: Record<string, unknown>,
      ): Promise<T> => {
        this.transactionCount += 1;
        this.transactionOptions = options;
        const snapshot = this.snapshot();
        let transactionWrote = false;
        const lockState: { release?: () => void } = {};
        const transactionClient = {
          ...transaction,
          $executeRaw: async (
            query: TemplateStringsArray,
            ...values: unknown[]
          ): Promise<number> => {
            void query;
            void values;
            const previous = this.superAdminLockTail;
            let release!: () => void;
            this.superAdminLockTail = new Promise<void>((resolve) => {
              release = resolve;
            });
            await previous;
            lockState.release = release;
            this.events.push("lock");
            return 1;
          },
          user: {
            ...transaction.user,
            create: async (arguments_: UserCreateArguments) => {
              transactionWrote = true;
              return transaction.user.create(arguments_);
            },
            update: async (arguments_: UserUpdateArguments) => {
              transactionWrote = true;
              return transaction.user.update(arguments_);
            },
          },
          userRole: {
            ...transaction.userRole,
            deleteMany: async (arguments_: {
              where: { userId: string; roleId: { in: string[] } };
            }) => {
              transactionWrote = true;
              return transaction.userRole.deleteMany(arguments_);
            },
            createMany: async (arguments_: {
              data: Array<{
                userId: string;
                roleId: string;
                assignedById: string;
              }>;
            }) => {
              transactionWrote = true;
              return transaction.userRole.createMany(arguments_);
            },
          },
          session: {
            ...transaction.session,
            updateMany: async (arguments_: Parameters<typeof transaction.session.updateMany>[0]) => {
              transactionWrote = true;
              return transaction.session.updateMany(arguments_);
            },
          },
          auditLog: {
            ...transaction.auditLog,
            create: async (arguments_: { data: Record<string, unknown> }) => {
              transactionWrote = true;
              return transaction.auditLog.create(arguments_);
            },
          },
        };
        try {
          return await callback(transactionClient);
        } catch (error) {
          if (transactionWrote) this.restore(snapshot);
          throw error;
        } finally {
          lockState.release?.();
        }
      },
    } as unknown as PrismaClient;
  }

  addUser(user: FakeUser, roleIds: string[] = []): void {
    this.users.push(user);
    roleIds.forEach((roleId) => {
      this.userRoles.push({
        id: `user-role-${this.userRoles.length + 1}`,
        userId: user.id,
        roleId,
        assignedById: null,
      });
    });
  }

  replaceRoles(userId: string, roleIds: string[]): void {
    this.userRoles = this.userRoles.filter(
      (assignment) => assignment.userId !== userId,
    );
    roleIds.forEach((roleId) => {
      this.userRoles.push({
        id: `user-role-${this.userRoles.length + 1}`,
        userId,
        roleId,
        assignedById: null,
      });
    });
  }

  serializedState(): string {
    return JSON.stringify(this.snapshot());
  }

  private withRoles(user: FakeUser) {
    return {
      ...user,
      userRoles: this.userRoles
        .filter((assignment) => assignment.userId === user.id)
        .map((assignment) => ({
          roleId: assignment.roleId,
          role: {
            ...this.roles.find((role) => role.id === assignment.roleId)!,
          },
        })),
    };
  }

  private actorRecord() {
    return {
      id: "user-actor",
      name: "Test Administrator",
      email: "actor@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: ROLE_IDS.admin,
            name: "ADMIN",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({
              permission: { key },
            })),
          },
        },
      ],
    };
  }

  private filterUsers(where: FakeUserWhere): FakeUser[] {
    return this.users.filter((user) => {
      if (where.isActive !== undefined && user.isActive !== where.isActive) {
        return false;
      }

      const roleCondition = where.userRoles?.some;
      if (roleCondition) {
        const assignments = this.userRoles.filter(
          (assignment) => assignment.userId === user.id,
        );
        const hasMatchingRole = assignments.some((assignment) => {
          const role = this.roles.find(
            (candidate) => candidate.id === assignment.roleId,
          );
          return (
            role !== undefined &&
            (roleCondition.roleId === undefined ||
              role.id === roleCondition.roleId) &&
            (roleCondition.role?.name === undefined ||
              role.name === roleCondition.role.name) &&
            (roleCondition.role?.isActive === undefined ||
              role.isActive === roleCondition.role.isActive)
          );
        });
        if (!hasMatchingRole) return false;
      }

      if (where.OR) {
        const matchesSearch = where.OR.some((condition) =>
          Object.entries(condition).some(([field, filter]) => {
            const value = user[field as "name" | "email" | "phone"];
            return (value ?? "")
              .toLocaleLowerCase()
              .includes(filter.contains.toLocaleLowerCase());
          }),
        );
        if (!matchesSearch) return false;
      }

      return true;
    });
  }

  private sortUsers(
    users: FakeUser[],
    orderBy:
      | Record<string, "asc" | "desc">
      | Array<Record<string, "asc" | "desc">>,
  ): FakeUser[] {
    const ordering = Array.isArray(orderBy) ? orderBy[0]! : orderBy;
    const [field, direction] = Object.entries(ordering)[0]!;
    return [...users].sort((left, right) => {
      const leftValue = left[field as keyof FakeUser];
      const rightValue = right[field as keyof FakeUser];
      const compared = String(leftValue ?? "").localeCompare(
        String(rightValue ?? ""),
      );
      return direction === "asc" ? compared : -compared;
    });
  }

  private snapshot(): FakeState {
    return structuredClone({
      users: this.users,
      roles: this.roles,
      userRoles: this.userRoles,
      sessions: this.sessions,
      auditLogs: this.auditLogs,
    });
  }

  private restore(snapshot: FakeState): void {
    this.users = snapshot.users;
    this.roles = snapshot.roles;
    this.userRoles = snapshot.userRoles;
    this.sessions = snapshot.sessions;
    this.auditLogs = snapshot.auditLogs;
  }
}

function makeUser(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    id: "user-target",
    name: "Target User",
    email: "target@example.com",
    phone: null,
    passwordHash: "existing-password-hash",
    isActive: true,
    mustChangePassword: false,
    failedLoginAttempts: 3,
    lockedUntil: new Date(NOW.getTime() + 60_000),
    passwordChangedAt: null,
    lastLoginAt: new Date(NOW.getTime() - 60_000),
    createdAt: new Date(NOW.getTime() - 120_000),
    updatedAt: new Date(NOW.getTime() - 120_000),
    ...overrides,
  };
}

function makeActor(
  permissions: string[] = [...USER_PERMISSIONS, "ROLE_MANAGE"],
  overrides: Partial<AuthUser> = {},
): AuthUser {
  return {
    id: "user-actor",
    name: "Test Administrator",
    email: "actor@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: ROLE_IDS.admin, name: "ADMIN" }],
    permissions,
    ...overrides,
  };
}

function actorWithout(permission: string): AuthUser {
  return makeActor(
    [...USER_PERMISSIONS, "ROLE_MANAGE"].filter(
      (candidate) => candidate !== permission,
    ),
  );
}

const fastDependencies = {
  now: () => NOW,
  hashPassword: async () => FAST_PASSWORD_HASH,
};

async function expectAuthError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

function roleIdsFor(
  database: FakeUserManagementDatabase,
  userId: string,
): string[] {
  return database.userRoles
    .filter((assignment) => assignment.userId === userId)
    .map((assignment) => assignment.roleId)
    .sort();
}

test("each User operation enforces its server permission before database access", async (context) => {
  const cases: Array<{
    name: string;
    permission: string;
    run: (
      database: FakeUserManagementDatabase,
      actor: AuthUser,
    ) => Promise<unknown>;
  }> = [
    {
      name: "list requires USER_VIEW",
      permission: "USER_VIEW",
      run: (database, actor) => listUsers(database.client, actor),
    },
    {
      name: "create requires USER_CREATE",
      permission: "USER_CREATE",
      run: (database, actor) =>
        createUser(
          database.client,
          actor,
          {
            name: "New User",
            email: "new@example.com",
            temporaryPassword: TEMPORARY_PASSWORD,
          },
          fastDependencies,
        ),
    },
    {
      name: "profile edit requires USER_EDIT",
      permission: "USER_EDIT",
      run: (database, actor) =>
        updateUserProfile(database.client, actor, "user-target", {
          name: "Changed",
        }),
    },
    {
      name: "Role assignment requires USER_EDIT",
      permission: "USER_EDIT",
      run: (database, actor) =>
        setUserRoles(database.client, actor, "user-target", [ROLE_IDS.admin]),
    },
    {
      name: "disable requires USER_DISABLE",
      permission: "USER_DISABLE",
      run: (database, actor) =>
        disableUser(
          database.client,
          actor,
          "user-target",
          fastDependencies,
        ),
    },
    {
      name: "enable requires USER_DISABLE",
      permission: "USER_DISABLE",
      run: (database, actor) =>
        enableUser(
          database.client,
          actor,
          "user-target",
          fastDependencies,
        ),
    },
    {
      name: "password reset requires USER_PASSWORD_RESET",
      permission: "USER_PASSWORD_RESET",
      run: (database, actor) =>
        resetUserPassword(
          database.client,
          actor,
          "user-target",
          TEMPORARY_PASSWORD,
          fastDependencies,
        ),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeUserManagementDatabase();
      const before = database.serializedState();

      await expectAuthError(
        testCase.run(database, actorWithout(testCase.permission)),
        "NOT_AUTHORIZED",
      );

      assert.equal(database.serializedState(), before);
      assert.equal(database.transactionCount, 0);
      assert.deepEqual(database.events, []);
    });
  }
});

test("mutations recheck the actor's current database permissions inside the transaction", async () => {
  const database = new FakeUserManagementDatabase();
  database.actorPermissions = [];
  const before = database.serializedState();

  await expectAuthError(
    disableUser(
      database.client,
      makeActor(["USER_DISABLE"]),
      "user-target",
      fastDependencies,
    ),
    "NOT_AUTHORIZED",
  );

  assert.equal(database.serializedState(), before);
  assert.equal(database.events[0], "lock");
  assert.equal(database.events.includes("update-user"), false);
  assert.equal(database.auditLogs.length, 0);
});

test("User list applies safe search, filter, sorting, pagination, and response fields", async () => {
  const database = new FakeUserManagementDatabase();
  database.addUser(
    makeUser({
      id: "user-alice",
      name: "Alice Staff",
      email: "alice@example.com",
      passwordHash: "alice-secret-hash",
      lockedUntil: null,
    }),
    [ROLE_IDS.viewer],
  );
  database.addUser(
    makeUser({
      id: "user-disabled",
      name: "Disabled Staff",
      email: "disabled@example.com",
      isActive: false,
      passwordHash: "disabled-secret-hash",
    }),
    [ROLE_IDS.viewer],
  );

  const result = await listUsers(database.client, makeActor(), {
    page: 2,
    pageSize: 1,
    search: " EXAMPLE.COM ",
    isActive: true,
    roleId: ROLE_IDS.viewer,
    sortBy: "email",
    sortOrder: "asc",
  });

  assert.deepEqual(result.pagination, {
    page: 2,
    pageSize: 1,
    total: 2,
    totalPages: 2,
  });
  assert.equal(result.users.length, 1);
  assert.equal(result.users[0]?.email, "target@example.com");
  assert.deepEqual(database.lastFindManyArguments?.orderBy, [
    { email: "asc" },
    { id: "asc" },
  ]);
  assert.equal(database.lastFindManyArguments?.skip, 1);
  assert.equal(database.lastFindManyArguments?.take, 1);

  const serialized = JSON.stringify(result);
  for (const forbidden of [
    "passwordHash",
    "failedLoginAttempts",
    "lockedUntil",
    "tokenHash",
    "alice-secret-hash",
  ]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("User list caps page and page size before calculating the Prisma offset", async () => {
  const database = new FakeUserManagementDatabase();

  const result = await listUsers(database.client, makeActor(), {
    page: Number.MAX_SAFE_INTEGER,
    pageSize: Number.MAX_SAFE_INTEGER,
  });

  assert.equal(result.pagination.page, 100_000);
  assert.equal(result.pagination.pageSize, 100);
  assert.equal(database.lastFindManyArguments?.skip, 9_999_900);
  assert.equal(database.lastFindManyArguments?.take, 100);
});

test("create normalizes input, sets secure defaults, and assigns multiple active Roles", async () => {
  const database = new FakeUserManagementDatabase();
  const actor = makeActor();

  const result = await createUser(
    database.client,
    actor,
    {
      name: "  New Staff Member  ",
      email: "  NEW.STAFF@Example.COM  ",
      phone: "  +977 9800000000  ",
      temporaryPassword: TEMPORARY_PASSWORD,
      roleIds: [ROLE_IDS.viewer, ROLE_IDS.admin, ROLE_IDS.viewer],
    },
    fastDependencies,
  );

  const stored = database.users.find((user) => user.id === result.id)!;
  assert.equal(stored.name, "New Staff Member");
  assert.equal(stored.email, "new.staff@example.com");
  assert.equal(stored.phone, "+977 9800000000");
  assert.equal(stored.passwordHash, FAST_PASSWORD_HASH);
  assert.equal(stored.isActive, true);
  assert.equal(stored.mustChangePassword, true);
  assert.equal(stored.failedLoginAttempts, 0);
  assert.deepEqual(roleIdsFor(database, stored.id), [
    ROLE_IDS.admin,
    ROLE_IDS.viewer,
  ]);
  assert.deepEqual(
    database.userRoles
      .filter((assignment) => assignment.userId === stored.id)
      .map((assignment) => assignment.assignedById),
    [actor.id, actor.id],
  );
  assert.deepEqual(
    result.roles.map((role) => role.name),
    ["ADMIN", "VIEWER"],
  );
  assert.equal(database.transactionOptions?.isolationLevel, "Serializable");
  assert.equal(database.events[0], "lock");
  assert.equal(database.auditLogs[0]?.action, "USER_CREATED");

  const serializedResponse = JSON.stringify(result);
  const serializedAudit = JSON.stringify(database.auditLogs[0]);
  for (const forbidden of [
    TEMPORARY_PASSWORD,
    FAST_PASSWORD_HASH,
    "passwordHash",
    "tokenHash",
  ]) {
    assert.equal(serializedResponse.includes(forbidden), false);
    assert.equal(serializedAudit.includes(forbidden), false);
  }
});

test("create rejects normalized duplicate email without changing the existing User", async () => {
  const database = new FakeUserManagementDatabase();
  const before = database.serializedState();

  await expectAuthError(
    createUser(
      database.client,
      makeActor(),
      {
        name: "Duplicate",
        email: "  TARGET@EXAMPLE.COM ",
        temporaryPassword: TEMPORARY_PASSWORD,
      },
      fastDependencies,
    ),
    "EMAIL_ALREADY_EXISTS",
  );

  assert.equal(database.serializedState(), before);
  assert.equal(database.auditLogs.length, 0);
});

test("create rejects a short temporary password before hashing or opening a transaction", async () => {
  const database = new FakeUserManagementDatabase();
  let hashCalls = 0;

  await expectAuthError(
    createUser(
      database.client,
      makeActor(),
      {
        name: "New User",
        email: "new@example.com",
        temporaryPassword: "too-short",
      },
      {
        hashPassword: async () => {
          hashCalls += 1;
          return FAST_PASSWORD_HASH;
        },
      },
    ),
    "VALIDATION_ERROR",
  );

  assert.equal(hashCalls, 0);
  assert.equal(database.transactionCount, 0);
  assert.equal(database.users.length, 1);
});

test("create uses the production Argon2id password helper", async () => {
  const database = new FakeUserManagementDatabase();
  const result = await createUser(database.client, makeActor(), {
    name: "Argon User",
    email: "argon@example.com",
    temporaryPassword: TEMPORARY_PASSWORD,
  });

  const stored = database.users.find((user) => user.id === result.id)!;
  assert.match(stored.passwordHash, /^\$argon2id\$/);
  assert.equal(
    await verifyPassword(stored.passwordHash, TEMPORARY_PASSWORD),
    true,
  );
  assert.equal(JSON.stringify(result).includes(stored.passwordHash), false);
  assert.equal(
    JSON.stringify(database.auditLogs).includes(stored.passwordHash),
    false,
  );
});

test("Role replacement supports active multiple Roles and rejects inactive Roles atomically", async () => {
  const database = new FakeUserManagementDatabase();
  const actor = makeActor();

  const result = await setUserRoles(database.client, actor, "user-target", [
    ROLE_IDS.viewer,
    ROLE_IDS.admin,
    ROLE_IDS.admin,
  ]);

  assert.deepEqual(roleIdsFor(database, "user-target"), [
    ROLE_IDS.admin,
    ROLE_IDS.viewer,
  ]);
  const adminAssignment = database.userRoles.find(
    (assignment) =>
      assignment.userId === "user-target" &&
      assignment.roleId === ROLE_IDS.admin,
  );
  assert.equal(adminAssignment?.assignedById, actor.id);
  assert.deepEqual(
    result.roles.map((role) => role.name),
    ["ADMIN", "VIEWER"],
  );
  assert.equal(database.auditLogs[0]?.action, "USER_ROLES_UPDATED");

  const beforeInactiveAttempt = database.serializedState();
  await expectAuthError(
    setUserRoles(database.client, actor, "user-target", [ROLE_IDS.inactive]),
    "ROLE_NOT_AVAILABLE",
  );
  assert.equal(database.serializedState(), beforeInactiveAttempt);
});

test("ROLE_MANAGE is required for every SUPER_ADMIN-sensitive operation", async (context) => {
  const normalAdmin = makeActor([...USER_PERMISSIONS]);

  await context.test("assign SUPER_ADMIN", async () => {
    const database = new FakeUserManagementDatabase();
    const before = database.serializedState();
    await expectAuthError(
      setUserRoles(database.client, normalAdmin, "user-target", [
        ROLE_IDS.superAdmin,
      ]),
      "NOT_AUTHORIZED",
    );
    assert.equal(database.serializedState(), before);
  });

  const protectedCases: Array<{
    name: string;
    run: (database: FakeUserManagementDatabase) => Promise<unknown>;
  }> = [
    {
      name: "remove SUPER_ADMIN",
      run: (database) =>
        setUserRoles(database.client, normalAdmin, "user-target", [
          ROLE_IDS.viewer,
        ]),
    },
    {
      name: "disable SUPER_ADMIN",
      run: (database) =>
        disableUser(
          database.client,
          normalAdmin,
          "user-target",
          fastDependencies,
        ),
    },
    {
      name: "reset SUPER_ADMIN password",
      run: (database) =>
        resetUserPassword(
          database.client,
          normalAdmin,
          "user-target",
          TEMPORARY_PASSWORD,
          fastDependencies,
        ),
    },
  ];

  for (const testCase of protectedCases) {
    await context.test(testCase.name, async () => {
      const database = new FakeUserManagementDatabase();
      database.replaceRoles("user-target", [ROLE_IDS.superAdmin]);
      const before = database.serializedState();
      await expectAuthError(testCase.run(database), "NOT_AUTHORIZED");
      assert.equal(database.serializedState(), before);
    });
  }
});

test("the advisory lock precedes last-active-SUPER_ADMIN checks for disable and demotion", async (context) => {
  const actor = makeActor();

  const cases: Array<{
    name: string;
    run: (database: FakeUserManagementDatabase) => Promise<unknown>;
  }> = [
    {
      name: "disable",
      run: (database) =>
        disableUser(
          database.client,
          actor,
          "user-target",
          fastDependencies,
        ),
    },
    {
      name: "Role removal",
      run: (database) =>
        setUserRoles(database.client, actor, "user-target", [ROLE_IDS.viewer]),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeUserManagementDatabase();
      database.replaceRoles("user-target", [ROLE_IDS.superAdmin]);
      const before = database.serializedState();

      await expectAuthError(testCase.run(database), "LAST_ACTIVE_SUPER_ADMIN");

      assert.equal(database.serializedState(), before);
      const lockIndex = database.events.indexOf("lock");
      const countIndex = database.events.indexOf("count-super-admin");
      assert.notEqual(lockIndex, -1);
      assert.notEqual(countIndex, -1);
      assert.ok(lockIndex < countIndex);
      assert.equal(database.events.includes("update-user"), false);
    });
  }
});

test("concurrent last-SUPER_ADMIN changes serialize and leave one active administrator", async () => {
  const database = new FakeUserManagementDatabase();
  database.addUser(
    makeUser({ id: "super-admin-a", name: "Super Admin A", email: "super-a@example.com" }),
    [ROLE_IDS.superAdmin],
  );
  database.addUser(
    makeUser({ id: "super-admin-b", name: "Super Admin B", email: "super-b@example.com" }),
    [ROLE_IDS.superAdmin],
  );
  const actor = makeActor();

  const results = await Promise.allSettled([
    disableUser(database.client, actor, "super-admin-a", fastDependencies),
    disableUser(database.client, actor, "super-admin-b", fastDependencies),
  ]);

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const failure = results.find((result) => result.status === "rejected");
  assert.ok(failure && failure.status === "rejected");
  assert.ok(failure.reason instanceof AuthError);
  assert.equal(failure.reason.code, "LAST_ACTIVE_SUPER_ADMIN");

  const activeSuperAdmins = database.users.filter((user) =>
    user.isActive && database.userRoles.some((assignment) =>
      assignment.userId === user.id && assignment.roleId === ROLE_IDS.superAdmin,
    ),
  );
  assert.equal(activeSuperAdmins.length, 1);
});

test("disable revokes only active target Sessions and preserves User and Session rows", async () => {
  const database = new FakeUserManagementDatabase();
  const priorRevocation = new Date(NOW.getTime() - 120_000);
  database.sessions = [
    {
      id: "target-active",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: null,
    },
    {
      id: "target-expired",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() - 1),
      revokedAt: null,
    },
    {
      id: "target-revoked",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: priorRevocation,
    },
    {
      id: "other-active",
      userId: "user-other",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: null,
    },
  ];
  const rowCount = database.sessions.length;

  const result = await disableUser(
    database.client,
    makeActor(),
    "user-target",
    fastDependencies,
  );

  assert.equal(result.isActive, false);
  assert.equal(database.users[0]?.isActive, false);
  assert.deepEqual(database.sessions[0]?.revokedAt, NOW);
  assert.equal(database.sessions[1]?.revokedAt, null);
  assert.deepEqual(database.sessions[2]?.revokedAt, priorRevocation);
  assert.equal(database.sessions[3]?.revokedAt, null);
  assert.equal(database.sessions.length, rowCount);
  assert.equal(database.users.length, 1);
  assert.equal(database.auditLogs[0]?.action, "USER_DISABLED");
});

test("enable preserves all revoked Sessions", async () => {
  const database = new FakeUserManagementDatabase();
  database.users[0]!.isActive = false;
  const priorRevocation = new Date(NOW.getTime() - 120_000);
  database.sessions = [
    {
      id: "target-revoked",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: priorRevocation,
    },
  ];

  const result = await enableUser(
    database.client,
    makeActor(),
    "user-target",
    fastDependencies,
  );

  assert.equal(result.isActive, true);
  assert.deepEqual(database.sessions[0]?.revokedAt, priorRevocation);
  assert.equal(database.events.includes("revoke-sessions"), false);
  assert.equal(database.auditLogs[0]?.action, "USER_ENABLED");
});

test("admin reset replaces the hash, forces change, clears lockout, revokes all Sessions, and audits safely", async () => {
  const database = new FakeUserManagementDatabase();
  const priorRevocation = new Date(NOW.getTime() - 120_000);
  database.sessions = [
    {
      id: "target-active",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: null,
    },
    {
      id: "target-expired",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() - 1),
      revokedAt: null,
    },
    {
      id: "target-already-revoked",
      userId: "user-target",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: priorRevocation,
    },
    {
      id: "other-active",
      userId: "user-other",
      expiresAt: new Date(NOW.getTime() + 60_000),
      revokedAt: null,
    },
  ];

  const result = await resetUserPassword(
    database.client,
    makeActor(),
    "user-target",
    TEMPORARY_PASSWORD,
    fastDependencies,
  );
  const target = database.users[0]!;

  assert.deepEqual(result, { success: true, mustChangePassword: true });
  assert.equal(target.passwordHash, FAST_PASSWORD_HASH);
  assert.equal(target.mustChangePassword, true);
  assert.deepEqual(target.passwordChangedAt, NOW);
  assert.equal(target.failedLoginAttempts, 0);
  assert.equal(target.lockedUntil, null);
  assert.deepEqual(database.sessions[0]?.revokedAt, NOW);
  assert.deepEqual(database.sessions[1]?.revokedAt, NOW);
  assert.deepEqual(database.sessions[2]?.revokedAt, priorRevocation);
  assert.equal(database.sessions[3]?.revokedAt, null);
  assert.equal(database.auditLogs[0]?.action, "PASSWORD_RESET_BY_ADMIN");

  const serialized = JSON.stringify({
    result,
    audit: database.auditLogs[0],
  });
  for (const forbidden of [
    TEMPORARY_PASSWORD,
    FAST_PASSWORD_HASH,
    "passwordHash",
    "tokenHash",
  ]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("generic profile edit whitelists profile fields and cannot mutate security state", async () => {
  const database = new FakeUserManagementDatabase();
  const beforeHash = database.users[0]!.passwordHash;
  const beforeAssignments = roleIdsFor(database, "user-target");
  const input = {
    name: "  Updated Name  ",
    email: "  UPDATED@Example.COM ",
    phone: "  555-0100  ",
    passwordHash: "attacker-controlled-hash",
    isActive: false,
    mustChangePassword: true,
    failedLoginAttempts: 99,
    lockedUntil: NOW,
    passwordChangedAt: NOW,
    roleIds: [ROLE_IDS.superAdmin],
  } as UpdateUserProfileInput & Record<string, unknown>;

  const result = await updateUserProfile(
    database.client,
    makeActor(),
    "user-target",
    input,
  );
  const target = database.users[0]!;

  assert.equal(result.name, "Updated Name");
  assert.equal(result.email, "updated@example.com");
  assert.equal(result.phone, "555-0100");
  assert.equal(target.passwordHash, beforeHash);
  assert.equal(target.isActive, true);
  assert.equal(target.mustChangePassword, false);
  assert.equal(target.failedLoginAttempts, 3);
  assert.deepEqual(target.lockedUntil, new Date(NOW.getTime() + 60_000));
  assert.equal(target.passwordChangedAt, null);
  assert.deepEqual(roleIdsFor(database, "user-target"), beforeAssignments);
  assert.equal(
    JSON.stringify(database.auditLogs).includes("attacker-controlled-hash"),
    false,
  );
});

test("dangerous self-administration is rejected", async (context) => {
  const cases: Array<{
    name: string;
    run: (
      database: FakeUserManagementDatabase,
      actor: AuthUser,
    ) => Promise<unknown>;
  }> = [
    {
      name: "self-disable",
      run: (database, actor) =>
        disableUser(database.client, actor, actor.id, fastDependencies),
    },
    {
      name: "self-reset",
      run: (database, actor) =>
        resetUserPassword(
          database.client,
          actor,
          actor.id,
          TEMPORARY_PASSWORD,
          fastDependencies,
        ),
    },
    {
      name: "self-Role replacement",
      run: (database, actor) =>
        setUserRoles(database.client, actor, actor.id, [ROLE_IDS.admin]),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeUserManagementDatabase();
      database.users[0]!.id = "user-actor";
      database.userRoles[0]!.userId = "user-actor";
      const actor = makeActor();
      const before = database.serializedState();

      await expectAuthError(
        testCase.run(database, actor),
        "SELF_ADMINISTRATION_NOT_ALLOWED",
      );

      assert.equal(database.serializedState(), before);
      assert.equal(database.auditLogs.length, 0);
    });
  }
});

test("audit failure rolls back create, Role changes, disable, and reset atomically", async (context) => {
  const cases: Array<{
    name: string;
    prepare?: (database: FakeUserManagementDatabase) => void;
    run: (database: FakeUserManagementDatabase) => Promise<unknown>;
  }> = [
    {
      name: "create",
      run: (database) =>
        createUser(
          database.client,
          makeActor(),
          {
            name: "Rollback User",
            email: "rollback@example.com",
            temporaryPassword: TEMPORARY_PASSWORD,
            roleIds: [ROLE_IDS.admin],
          },
          fastDependencies,
        ),
    },
    {
      name: "Role replacement",
      run: (database) =>
        setUserRoles(database.client, makeActor(), "user-target", [
          ROLE_IDS.admin,
        ]),
    },
    {
      name: "disable",
      prepare: (database) => {
        database.sessions.push({
          id: "active-session",
          userId: "user-target",
          expiresAt: new Date(NOW.getTime() + 60_000),
          revokedAt: null,
        });
      },
      run: (database) =>
        disableUser(
          database.client,
          makeActor(),
          "user-target",
          fastDependencies,
        ),
    },
    {
      name: "password reset",
      prepare: (database) => {
        database.sessions.push({
          id: "active-session",
          userId: "user-target",
          expiresAt: new Date(NOW.getTime() + 60_000),
          revokedAt: null,
        });
      },
      run: (database) =>
        resetUserPassword(
          database.client,
          makeActor(),
          "user-target",
          TEMPORARY_PASSWORD,
          fastDependencies,
        ),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeUserManagementDatabase();
      testCase.prepare?.(database);
      database.failAudit = true;
      const before = database.serializedState();

      await assert.rejects(testCase.run(database), /Simulated audit failure/);

      assert.equal(database.serializedState(), before);
      assert.equal(database.auditLogs.length, 0);
    });
  }
});

test("every User mutation route rejects a cross-origin request before database authentication", async (context) => {
  const userId = "00000000-0000-4000-8000-000000000001";
  const routeContext = () => ({ params: Promise.resolve({ id: userId }) });
  const cases: Array<{
    name: string;
    method: string;
    path: string;
    invoke: (request: Request) => Promise<Response>;
  }> = [
    {
      name: "create",
      method: "POST",
      path: "/api/users",
      invoke: createUserRoute,
    },
    {
      name: "profile update",
      method: "PATCH",
      path: `/api/users/${userId}`,
      invoke: (request) => updateUserRoute(request, routeContext()),
    },
    {
      name: "Role replacement",
      method: "PUT",
      path: `/api/users/${userId}/roles`,
      invoke: (request) => setUserRolesRoute(request, routeContext()),
    },
    {
      name: "enable",
      method: "POST",
      path: `/api/users/${userId}/enable`,
      invoke: (request) => enableUserRoute(request, routeContext()),
    },
    {
      name: "disable",
      method: "POST",
      path: `/api/users/${userId}/disable`,
      invoke: (request) => disableUserRoute(request, routeContext()),
    },
    {
      name: "password reset",
      method: "POST",
      path: `/api/users/${userId}/reset-password`,
      invoke: (request) => resetUserPasswordRoute(request, routeContext()),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const response = await testCase.invoke(
        new Request(`http://localhost:3000${testCase.path}`, {
          method: testCase.method,
          headers: { origin: "https://attacker.example" },
        }),
      );

      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), {
        error: {
          code: "NOT_AUTHORIZED",
          message: "Request origin is not allowed.",
        },
      });
    });
  }
});

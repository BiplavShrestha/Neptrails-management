import { Prisma, type PrismaClient } from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { EmailValidationError, validateEmail } from "@/server/auth/email";
import { AuthError } from "@/server/auth/errors";
import {
  hashPassword,
  PasswordValidationError,
  validatePassword,
} from "@/server/auth/password";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import { SUPER_ADMIN_STATE_LOCK_ID } from "@/server/auth/security-lock";
import type { AuthUser } from "@/server/auth/types";

const SUPER_ADMIN_ROLE_NAME = "SUPER_ADMIN";
const MAX_USER_LIST_PAGE = 100_000;

type UserManagementDependencies = {
  now?: () => Date;
  hashPassword?: typeof hashPassword;
};

export type ManagedRole = {
  id: string;
  name: string;
  isActive: boolean;
};

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  roles: ManagedRole[];
};

export type UserListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  isActive?: boolean;
  roleId?: string;
  sortBy?: "name" | "email" | "createdAt" | "lastLoginAt" | "isActive";
  sortOrder?: "asc" | "desc";
};

export type UserListResult = {
  users: ManagedUser[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type CreateUserInput = {
  name: string;
  email: string;
  phone?: string | null;
  temporaryPassword: string;
  roleIds?: string[];
};

export type UpdateUserProfileInput = {
  name?: string;
  email?: string;
  phone?: string | null;
};

export type ResetUserPasswordResult = {
  success: true;
  mustChangePassword: true;
};

const managedUserSelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  userRoles: {
    select: {
      role: {
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      },
    },
  },
});

type ManagedUserRecord = Prisma.UserGetPayload<{
  select: typeof managedUserSelect;
}>;

const targetUserSelect = Prisma.validator<Prisma.UserSelect>()({
  ...managedUserSelect,
  userRoles: {
    select: {
      roleId: true,
      role: {
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      },
    },
  },
});

type TargetUserRecord = Prisma.UserGetPayload<{
  select: typeof targetUserSelect;
}>;

export async function listUsers(
  client: PrismaClient,
  actor: AuthUser,
  input: UserListInput = {},
): Promise<UserListResult> {
  authorize(actor, "USER_VIEW");

  const page = Math.min(
    normalizePositiveInteger(input.page, 1),
    MAX_USER_LIST_PAGE,
  );
  const pageSize = Math.min(normalizePositiveInteger(input.pageSize, 20), 100);
  const search = input.search?.trim().slice(0, 100);
  const where: Prisma.UserWhereInput = {
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
    ...(input.roleId
      ? { userRoles: { some: { roleId: input.roleId } } }
      : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
            { phone: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const orderBy = getUserOrderBy(
    input.sortBy ?? "createdAt",
    input.sortOrder ?? "desc",
  );

  const [records, total] = await Promise.all([
    client.user.findMany({
      where,
      select: managedUserSelect,
      orderBy: [orderBy, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.user.count({ where }),
  ]);

  return {
    users: records.map(toManagedUser),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function getUser(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
): Promise<ManagedUser> {
  authorize(actor, "USER_VIEW");

  const user = await client.user.findUnique({
    where: { id: userId },
    select: managedUserSelect,
  });

  if (!user) {
    throw userNotFoundError();
  }

  return toManagedUser(user);
}

export async function listAssignableRoles(
  client: PrismaClient,
  actor: AuthUser,
): Promise<ManagedRole[]> {
  authorize(actor, "USER_VIEW");

  const roles = await client.role.findMany({
    where: { isActive: true },
    select: { id: true, name: true, isActive: true },
    orderBy: { name: "asc" },
  });

  return roles.filter(
    (role) =>
      role.name !== SUPER_ADMIN_ROLE_NAME ||
      actor.permissions.includes("ROLE_MANAGE"),
  );
}

export async function createUser(
  client: PrismaClient,
  actor: AuthUser,
  input: CreateUserInput,
  dependencies: UserManagementDependencies = {},
): Promise<ManagedUser> {
  authorize(actor, "USER_CREATE");

  const name = validateName(input.name);
  const email = validateUserEmail(input.email);
  const phone = normalizePhone(input.phone);
  const roleIds = uniqueIds(input.roleIds ?? []);
  validateTemporaryPassword(input.temporaryPassword);
  const passwordHasher = dependencies.hashPassword ?? hashPassword;
  const passwordHash = await passwordHasher(input.temporaryPassword);
  const now = (dependencies.now ?? (() => new Date()))();

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await acquireSuperAdminSecurityLock(transaction);
      const roles = await requireActiveRoles(transaction, roleIds);
      requireRoleManageForSuperAdmin(actor, roles.some(isSuperAdminRole));
      await assertActorStillAuthorized(
        transaction,
        actor.id,
        "USER_CREATE",
        roles.some(isSuperAdminRole),
      );

      const existing = await transaction.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing) {
        throw emailAlreadyExistsError();
      }

      const user = await transaction.user.create({
        data: {
          name,
          email,
          phone,
          passwordHash,
          isActive: true,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          ...(roleIds.length
            ? {
                userRoles: {
                  create: roleIds.map((roleId) => ({
                    roleId,
                    assignedById: actor.id,
                  })),
                },
              }
            : {}),
        },
        select: managedUserSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "USER_CREATED",
          entityType: "User",
          entityId: user.id,
          entityLabel: user.email,
          newValue: {
            name: user.name,
            email: user.email,
            phone: user.phone,
            isActive: user.isActive,
            mustChangePassword: user.mustChangePassword,
            roleIds,
          },
          metadata: {
            source: "admin-user-management",
            createdAt: now.toISOString(),
          },
        },
        select: { id: true },
      });

      return toManagedUser(user);
    });
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    if (isUniqueConstraintError(error)) {
      throw emailAlreadyExistsError();
    }
    throw error;
  }
}

export async function updateUserProfile(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  input: UpdateUserProfileInput,
): Promise<ManagedUser> {
  authorize(actor, "USER_EDIT");

  const data: {
    name?: string;
    email?: string;
    phone?: string | null;
  } = {};
  if (input.name !== undefined) data.name = validateName(input.name);
  if (input.email !== undefined) data.email = validateUserEmail(input.email);
  if (input.phone !== undefined) data.phone = normalizePhone(input.phone);
  if (Object.keys(data).length === 0) {
    throw new AuthError("VALIDATION_ERROR", "No profile changes supplied.", 400);
  }

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await acquireSuperAdminSecurityLock(transaction);
      const target = await findTargetUser(transaction, userId);
      requireRoleManageForSuperAdmin(actor, hasAnySuperAdminRole(target));
      await assertActorStillAuthorized(
        transaction,
        actor.id,
        "USER_EDIT",
        hasAnySuperAdminRole(target),
      );

      if (data.email && data.email !== target.email) {
        const existing = await transaction.user.findUnique({
          where: { email: data.email },
          select: { id: true },
        });
        if (existing && existing.id !== target.id) {
          throw emailAlreadyExistsError();
        }
      }

      const updated = await transaction.user.update({
        where: { id: target.id },
        data,
        select: managedUserSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "USER_UPDATED",
          entityType: "User",
          entityId: target.id,
          entityLabel: updated.email,
          oldValue: {
            name: target.name,
            email: target.email,
            phone: target.phone,
          },
          newValue: {
            name: updated.name,
            email: updated.email,
            phone: updated.phone,
          },
          metadata: { source: "admin-user-management" },
        },
        select: { id: true },
      });

      return toManagedUser(updated);
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraintError(error)) throw emailAlreadyExistsError();
    throw error;
  }
}

export async function setUserRoles(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  suppliedRoleIds: string[],
): Promise<ManagedUser> {
  authorize(actor, "USER_EDIT");
  const desiredRoleIds = uniqueIds(suppliedRoleIds);

  return runSerializableTransaction(client, async (transaction) => {
    await acquireSuperAdminSecurityLock(transaction);
    const target = await findTargetUser(transaction, userId);

    if (target.id === actor.id) {
      throw new AuthError(
        "SELF_ADMINISTRATION_NOT_ALLOWED",
        "You cannot change your own Role assignments.",
        400,
      );
    }

    const desiredRoles = await requireActiveRoles(transaction, desiredRoleIds);
    const currentHasSuperAdmin = hasAnySuperAdminRole(target);
    const desiredHasSuperAdmin = desiredRoles.some(isSuperAdminRole);
    requireRoleManageForSuperAdmin(
      actor,
      currentHasSuperAdmin || desiredHasSuperAdmin,
    );
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "USER_EDIT",
      currentHasSuperAdmin || desiredHasSuperAdmin,
    );

    if (
      target.isActive &&
      hasEffectiveSuperAdminRole(target) &&
      !desiredHasSuperAdmin
    ) {
      await assertAnotherActiveSuperAdmin(transaction);
    }

    const currentRoleIds = target.userRoles.map(({ roleId }) => roleId);
    const desiredRoleIdSet = new Set(desiredRoleIds);
    const currentRoleIdSet = new Set(currentRoleIds);
    const removedRoleIds = currentRoleIds.filter(
      (roleId) => !desiredRoleIdSet.has(roleId),
    );
    const addedRoleIds = desiredRoleIds.filter(
      (roleId) => !currentRoleIdSet.has(roleId),
    );

    if (removedRoleIds.length) {
      await transaction.userRole.deleteMany({
        where: {
          userId: target.id,
          roleId: { in: removedRoleIds },
        },
      });
    }
    if (addedRoleIds.length) {
      await transaction.userRole.createMany({
        data: addedRoleIds.map((roleId) => ({
          userId: target.id,
          roleId,
          assignedById: actor.id,
        })),
      });
    }

    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "USER_ROLES_UPDATED",
        entityType: "User",
        entityId: target.id,
        entityLabel: target.email,
        oldValue: {
          roles: target.userRoles.map(({ role }) => ({
            id: role.id,
            name: role.name,
          })),
        },
        newValue: {
          roles: desiredRoles.map((role) => ({ id: role.id, name: role.name })),
        },
        metadata: { source: "admin-user-management" },
      },
      select: { id: true },
    });

    return getManagedUserOrThrow(transaction, target.id);
  });
}

export async function disableUser(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  dependencies: UserManagementDependencies = {},
): Promise<ManagedUser> {
  return setUserActive(client, actor, userId, false, dependencies);
}

export async function enableUser(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  dependencies: UserManagementDependencies = {},
): Promise<ManagedUser> {
  return setUserActive(client, actor, userId, true, dependencies);
}

export async function resetUserPassword(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  temporaryPassword: string,
  dependencies: UserManagementDependencies = {},
): Promise<ResetUserPasswordResult> {
  authorize(actor, "USER_PASSWORD_RESET");

  if (actor.id === userId) {
    throw new AuthError(
      "SELF_ADMINISTRATION_NOT_ALLOWED",
      "Use the self-service password-change page for your own account.",
      400,
    );
  }

  validateTemporaryPassword(temporaryPassword);
  const passwordHash = await (dependencies.hashPassword ?? hashPassword)(
    temporaryPassword,
  );
  const now = (dependencies.now ?? (() => new Date()))();

  return runSerializableTransaction(client, async (transaction) => {
    await acquireSuperAdminSecurityLock(transaction);
    const target = await findTargetUser(transaction, userId);
    requireRoleManageForSuperAdmin(actor, hasAnySuperAdminRole(target));
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "USER_PASSWORD_RESET",
      hasAnySuperAdminRole(target),
    );

    await transaction.user.update({
      where: { id: target.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
      select: { id: true },
    });

    await transaction.session.updateMany({
      where: {
        userId: target.id,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "PASSWORD_RESET_BY_ADMIN",
        entityType: "User",
        entityId: target.id,
        entityLabel: target.email,
        metadata: { source: "admin-user-management" },
      },
      select: { id: true },
    });

    return { success: true, mustChangePassword: true };
  });
}

async function setUserActive(
  client: PrismaClient,
  actor: AuthUser,
  userId: string,
  isActive: boolean,
  dependencies: UserManagementDependencies,
): Promise<ManagedUser> {
  authorize(actor, "USER_DISABLE");

  if (!isActive && actor.id === userId) {
    throw new AuthError(
      "SELF_ADMINISTRATION_NOT_ALLOWED",
      "You cannot disable your own account.",
      400,
    );
  }

  const now = (dependencies.now ?? (() => new Date()))();

  return runSerializableTransaction(client, async (transaction) => {
    await acquireSuperAdminSecurityLock(transaction);
    const target = await findTargetUser(transaction, userId);
    requireRoleManageForSuperAdmin(actor, hasAnySuperAdminRole(target));
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "USER_DISABLE",
      hasAnySuperAdminRole(target),
    );

    if (!isActive && target.isActive && hasEffectiveSuperAdminRole(target)) {
      await assertAnotherActiveSuperAdmin(transaction);
    }

    if (target.isActive === isActive) {
      return toManagedUser(target);
    }

    const updated = await transaction.user.update({
      where: { id: target.id },
      data: { isActive },
      select: managedUserSelect,
    });

    if (!isActive) {
      await transaction.session.updateMany({
        where: {
          userId: target.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });
    }

    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: isActive ? "USER_ENABLED" : "USER_DISABLED",
        entityType: "User",
        entityId: target.id,
        entityLabel: target.email,
        oldValue: { isActive: target.isActive },
        newValue: { isActive },
        metadata: { source: "admin-user-management" },
      },
      select: { id: true },
    });

    return toManagedUser(updated);
  });
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

function requireRoleManageForSuperAdmin(
  actor: AuthUser,
  superAdminSensitive: boolean,
): void {
  if (superAdminSensitive) {
    assertPermission(actor, "ROLE_MANAGE");
  }
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
  requireRoleManage: boolean,
): Promise<void> {
  const actorRecord = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });

  if (!actorRecord?.isActive) {
    throw new AuthError(
      "NOT_AUTHENTICATED",
      "Authentication is required.",
      401,
    );
  }

  const currentActor = toAuthUser(actorRecord);
  authorize(currentActor, permission);
  if (requireRoleManage) {
    assertPermission(currentActor, "ROLE_MANAGE");
  }
}

async function acquireSuperAdminSecurityLock(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(${SUPER_ADMIN_STATE_LOCK_ID})
  `;
}

async function assertAnotherActiveSuperAdmin(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  const activeSuperAdminCount = await transaction.user.count({
    where: {
      isActive: true,
      userRoles: {
        some: {
          role: {
            name: SUPER_ADMIN_ROLE_NAME,
            isActive: true,
          },
        },
      },
    },
  });

  if (activeSuperAdminCount <= 1) {
    throw new AuthError(
      "LAST_ACTIVE_SUPER_ADMIN",
      "The last active Super Admin cannot be disabled or demoted.",
      409,
    );
  }
}

async function findTargetUser(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<TargetUserRecord> {
  const target = await transaction.user.findUnique({
    where: { id: userId },
    select: targetUserSelect,
  });

  if (!target) {
    throw userNotFoundError();
  }

  return target;
}

async function getManagedUserOrThrow(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<ManagedUser> {
  const user = await transaction.user.findUnique({
    where: { id: userId },
    select: managedUserSelect,
  });

  if (!user) throw userNotFoundError();
  return toManagedUser(user);
}

async function requireActiveRoles(
  transaction: Prisma.TransactionClient,
  roleIds: string[],
): Promise<ManagedRole[]> {
  if (roleIds.length === 0) return [];

  const roles = await transaction.role.findMany({
    where: { id: { in: roleIds } },
    select: { id: true, name: true, isActive: true },
    orderBy: { name: "asc" },
  });

  if (roles.length !== roleIds.length || roles.some((role) => !role.isActive)) {
    throw new AuthError(
      "ROLE_NOT_AVAILABLE",
      "One or more selected Roles are unavailable.",
      400,
    );
  }

  return roles;
}

function toManagedUser(user: ManagedUserRecord): ManagedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    roles: user.userRoles
      .map(({ role }) => ({
        id: role.id,
        name: role.name,
        isActive: role.isActive,
      }))
      .sort((left, right) => left.name.localeCompare(right.name)),
  };
}

function validateName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 200) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Name is required and must be 200 characters or fewer.",
      400,
    );
  }
  return name;
}

function validateUserEmail(value: string): string {
  try {
    const email = validateEmail(value);
    if (email.length > 320) {
      throw new EmailValidationError();
    }
    return email;
  } catch (error) {
    if (error instanceof EmailValidationError) {
      throw new AuthError("VALIDATION_ERROR", error.message, 400);
    }
    throw error;
  }
}

function validateTemporaryPassword(value: string): void {
  try {
    validatePassword(value);
  } catch (error) {
    if (error instanceof PasswordValidationError) {
      throw new AuthError("VALIDATION_ERROR", error.message, 400);
    }
    throw error;
  }
}

function normalizePhone(value: string | null | undefined): string | null {
  const phone = value?.trim();
  if (phone && phone.length > 100) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Phone must be 100 characters or fewer.",
      400,
    );
  }
  return phone || null;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function isSuperAdminRole(role: { name: string }): boolean {
  return role.name === SUPER_ADMIN_ROLE_NAME;
}

function hasAnySuperAdminRole(user: TargetUserRecord): boolean {
  return user.userRoles.some(({ role }) => isSuperAdminRole(role));
}

function hasEffectiveSuperAdminRole(user: TargetUserRecord): boolean {
  return user.userRoles.some(
    ({ role }) => role.isActive && isSuperAdminRole(role),
  );
}

function getUserOrderBy(
  sortBy: NonNullable<UserListInput["sortBy"]>,
  sortOrder: NonNullable<UserListInput["sortOrder"]>,
): Prisma.UserOrderByWithRelationInput {
  switch (sortBy) {
    case "name":
      return { name: sortOrder };
    case "email":
      return { email: sortOrder };
    case "lastLoginAt":
      return { lastLoginAt: sortOrder };
    case "isActive":
      return { isActive: sortOrder };
    case "createdAt":
    default:
      return { createdAt: sortOrder };
  }
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

async function runSerializableTransaction<T>(
  client: PrismaClient,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (
    let attempt = 1;
    attempt <= AUTH_TRANSACTION_ATTEMPTS;
    attempt += 1
  ) {
    try {
      return await client.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (isSerializationConflict(error) && attempt < AUTH_TRANSACTION_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Unreachable transaction retry state.");
}

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002") ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002")
  );
}

function emailAlreadyExistsError(): AuthError {
  return new AuthError(
    "EMAIL_ALREADY_EXISTS",
    "A User with that email already exists.",
    409,
  );
}

function userNotFoundError(): AuthError {
  return new AuthError("USER_NOT_FOUND", "User was not found.", 404);
}

import { Prisma, type PrismaClient } from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

const SUPER_ADMIN_ROLE_NAME = "SUPER_ADMIN";
const SYSTEM_ROLE_NAMES = new Set([
  "SUPER_ADMIN", "ADMIN", "DISCOVERY_MANAGER", "DISCOVERY_STAFF",
  "SALES_MANAGER", "SALES_STAFF", "DATA_MANAGER", "VIEWER",
]);
const MAX_PAGE = 100_000;
const PAGE_SIZE = 25;
const TX_OPTIONS = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 20_000 };

export type RoleListInput = { page?: number; search?: string; status?: "all" | "active" | "inactive" };
export type RoleInput = { name?: string; description?: string | null; isActive?: boolean };

function authorize(actor: AuthUser) {
  assertPasswordChangeState(actor);
  assertPermission(actor, "ROLE_MANAGE");
}

async function reauthorize(tx: Prisma.TransactionClient, actorId: string) {
  const record = await tx.user.findUnique({ where: { id: actorId }, select: authUserSelect });
  if (!record?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  const current = toAuthUser(record);
  authorize(current);
  return current;
}

function validateRoleName(value: string) {
  const name = value.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) throw new AuthError("VALIDATION_ERROR", "Role name must use 2–64 uppercase letters, digits, or underscores and start with a letter.", 400);
  if (SYSTEM_ROLE_NAMES.has(name)) throw new AuthError("ROLE_SYSTEM_MANAGED", "This name is reserved for a system Role.", 409);
  return name;
}

function validateDescription(value: string | null | undefined) {
  if (value != null && value.length > 2_000) throw new AuthError("VALIDATION_ERROR", "Role description must be 2,000 characters or fewer.", 400);
  return value?.trim() || null;
}

function roleNotFound() { return new AuthError("ROLE_NOT_FOUND", "Role was not found.", 404); }

function groupForPermission(key: string) {
  if (key.startsWith("CUSTOM_")) return "Custom Data";
  if (key.startsWith("DISCOVERY_INTERNAL_NOTE_")) return "Internal Notes";
  const prefix = key.split("_")[0];
  const names: Record<string, string> = {
    AREA: "Types / Areas", TYPE: "Types / Areas", SOURCE: "Sources", CONTACT: "Contacts", TASK: "Tasks",
    VERIFICATION: "Verification", CLAIM: "Claims", USER: "Users", ROLE: "Roles", DELETED: "Deleted Items",
    IMPORT: "Import / Export", EXPORT: "Import / Export", ANALYTICS: "Analytics", AUDIT: "Audit", DISCOVERY: "Discovery",
  };
  return names[prefix!] ?? "Other";
}

export async function listRoles(client: PrismaClient, actor: AuthUser, input: RoleListInput = {}) {
  authorize(actor);
  const page = Number.isSafeInteger(input.page) && (input.page ?? 0) > 0 ? Math.min(input.page!, MAX_PAGE) : 1;
  const search = input.search?.trim().slice(0, 100);
  const where: Prisma.RoleWhereInput = {
    ...(input.status === "active" ? { isActive: true } : input.status === "inactive" ? { isActive: false } : {}),
    ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }] } : {}),
  };
  const [roles, total] = await Promise.all([
    client.role.findMany({ where, select: { id: true, name: true, description: true, isSystem: true, isActive: true, createdAt: true, updatedAt: true, _count: { select: { rolePermissions: true, userRoles: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    client.role.count({ where }),
  ]);
  return { roles: roles.map(({ _count, ...role }) => ({ ...role, permissionCount: _count.rolePermissions, userCount: _count.userRoles })), pagination: { page, pageSize: PAGE_SIZE, total, totalPages: Math.ceil(total / PAGE_SIZE) } };
}

export async function getRole(client: PrismaClient, actor: AuthUser, roleId: string) {
  authorize(actor);
  const role = await client.role.findUnique({ where: { id: roleId }, select: { id: true, name: true, description: true, isSystem: true, isActive: true, createdAt: true, updatedAt: true, _count: { select: { userRoles: true } }, rolePermissions: { select: { permission: { select: { id: true, key: true, description: true } } } } } });
  if (!role) throw roleNotFound();
  return { id: role.id, name: role.name, description: role.description, isSystem: role.isSystem, isActive: role.isActive, createdAt: role.createdAt, updatedAt: role.updatedAt, userCount: role._count.userRoles, permissions: role.rolePermissions.map(({ permission }) => permission).sort((a, b) => a.key.localeCompare(b.key)) };
}

export async function listPermissions(client: PrismaClient, actor: AuthUser) {
  authorize(actor);
  const permissions = await client.permission.findMany({ select: { id: true, key: true, description: true }, orderBy: { key: "asc" } });
  const groups = new Map<string, typeof permissions>();
  for (const permission of permissions) {
    const group = groupForPermission(permission.key);
    groups.set(group, [...(groups.get(group) ?? []), permission]);
  }
  return { groups: [...groups].map(([name, entries]) => ({ name, permissions: entries })) };
}

export async function createRole(client: PrismaClient, actor: AuthUser, input: { name: string; description?: string | null }) {
  authorize(actor);
  const name = validateRoleName(input.name);
  const description = validateDescription(input.description);
  try {
    return await runTransaction(client, async (tx) => {
      await reauthorize(tx, actor.id);
      const role = await tx.role.create({ data: { name, description, isSystem: false, isActive: true }, select: { id: true, name: true, description: true, isSystem: true, isActive: true, createdAt: true, updatedAt: true } });
      await tx.auditLog.create({ data: { actorId: actor.id, action: "ROLE_CREATED", entityType: "Role", entityId: role.id, entityLabel: role.name, newValue: { name: role.name, description: role.description }, metadata: { source: "role-administration" } }, select: { id: true } });
      return role;
    });
  } catch (error) {
    if (isUniqueError(error)) throw new AuthError("ROLE_NAME_EXISTS", "A Role with this name already exists.", 409);
    throw error;
  }
}

export async function updateRole(client: PrismaClient, actor: AuthUser, roleId: string, input: RoleInput) {
  authorize(actor);
  if (Object.keys(input).length === 0) throw new AuthError("VALIDATION_ERROR", "At least one Role field is required.", 400);
  const name = input.name === undefined ? undefined : validateRoleName(input.name);
  const description = input.description === undefined ? undefined : validateDescription(input.description);
  return runTransaction(client, async (tx) => {
    await reauthorize(tx, actor.id);
    const existing = await tx.role.findUnique({ where: { id: roleId }, select: { id: true, name: true, description: true, isSystem: true, isActive: true } });
    if (!existing) throw roleNotFound();
    if (existing.isSystem || SYSTEM_ROLE_NAMES.has(existing.name)) throw new AuthError("ROLE_SYSTEM_MANAGED", "Seeded system Role metadata is managed by the application.", 409);
    const changed: Prisma.RoleUpdateInput = {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    };
    const updated = await tx.role.update({ where: { id: roleId }, data: changed, select: { id: true, name: true, description: true, isSystem: true, isActive: true, createdAt: true, updatedAt: true } });
    const statusOnly = Object.keys(input).length === 1 && input.isActive !== undefined;
    const action = statusOnly ? input.isActive ? "ROLE_ENABLED" : "ROLE_DISABLED" : "ROLE_UPDATED";
    await tx.auditLog.create({ data: { actorId: actor.id, action, entityType: "Role", entityId: roleId, entityLabel: updated.name, oldValue: { name: existing.name, description: existing.description, isActive: existing.isActive }, newValue: { name: updated.name, description: updated.description, isActive: updated.isActive }, metadata: { source: "role-administration", changedKeys: Object.keys(input) } }, select: { id: true } });
    return updated;
  }).catch((error: unknown) => {
    if (isUniqueError(error)) throw new AuthError("ROLE_NAME_EXISTS", "A Role with this name already exists.", 409);
    throw error;
  });
}

export async function replaceRolePermissions(client: PrismaClient, actor: AuthUser, roleId: string, permissionIds: string[]) {
  authorize(actor);
  if (new Set(permissionIds).size !== permissionIds.length) throw new AuthError("VALIDATION_ERROR", "Permission assignments must be distinct.", 400);
  return runTransaction(client, async (tx) => {
    const currentActor = await reauthorize(tx, actor.id);
    const role = await tx.role.findUnique({ where: { id: roleId }, select: { id: true, name: true, isSystem: true, rolePermissions: { select: { permissionId: true, permission: { select: { key: true } } } } } });
    if (!role) throw roleNotFound();
    if (role.name === SUPER_ADMIN_ROLE_NAME) throw new AuthError("ROLE_SYSTEM_MANAGED", "SUPER_ADMIN permissions are system-managed and cannot be changed here.", 409);
    const permissions = permissionIds.length ? await tx.permission.findMany({ where: { id: { in: permissionIds } }, select: { id: true, key: true } }) : [];
    if (permissions.length !== permissionIds.length) throw new AuthError("VALIDATION_ERROR", "One or more Permission catalog entries are unavailable.", 400);
    const existingIds = new Set(role.rolePermissions.map(({ permissionId }) => permissionId));
    const desiredIds = new Set(permissionIds);
    const added = permissions.filter(({ id }) => !existingIds.has(id));
    const removed = role.rolePermissions.filter(({ permissionId }) => !desiredIds.has(permissionId));
    if (removed.length) await tx.rolePermission.deleteMany({ where: { roleId, permissionId: { in: removed.map(({ permissionId }) => permissionId) } } });
    if (added.length) await tx.rolePermission.createMany({ data: added.map(({ id }) => ({ roleId, permissionId: id })), skipDuplicates: true });
    await tx.auditLog.create({ data: { actorId: currentActor.id, action: "ROLE_PERMISSIONS_UPDATED", entityType: "Role", entityId: roleId, entityLabel: role.name, oldValue: { permissionKeys: role.rolePermissions.map(({ permission }) => permission.key) }, newValue: { permissionKeys: permissions.map(({ key }) => key).sort() }, metadata: { source: "role-administration", addedPermissionKeys: added.map(({ key }) => key).sort(), removedPermissionKeys: removed.map(({ permission }) => permission.key).sort(), addedCount: added.length, removedCount: removed.length } }, select: { id: true } });
    return { roleId, permissions: permissions.map(({ id, key }) => ({ id, key })).sort((a, b) => a.key.localeCompare(b.key)), added: added.map(({ key }) => key).sort(), removed: removed.map(({ permission }) => permission.key).sort() };
  });
}

async function runTransaction<T>(client: PrismaClient, callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; attempt <= AUTH_TRANSACTION_ATTEMPTS; attempt += 1) {
    try { return await client.$transaction(callback, TX_OPTIONS); }
    catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt === AUTH_TRANSACTION_ATTEMPTS) throw error;
    }
  }
  throw new AuthError("AUTHENTICATION_UNAVAILABLE", "Role administration is temporarily unavailable.", 503);
}

function isUniqueError(error: unknown) { return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"; }

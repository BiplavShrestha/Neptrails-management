import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { GET as listRolesRoute, POST as createRoleRoute } from "@/app/api/roles/route";
import { PATCH as updateRoleRoute } from "@/app/api/roles/[id]/route";
import { PUT as updateRolePermissionsRoute } from "@/app/api/roles/[id]/permissions/route";

import { createRole, getRole, listPermissions, listRoles, replaceRolePermissions, updateRole } from "./role-management";

type FakeRole = { id: string; name: string; description: string | null; isSystem: boolean; isActive: boolean; createdAt: Date; updatedAt: Date };
const roleRows: FakeRole[] = [
  { id: "00000000-0000-4000-8000-000000000001", name: "ADMIN", description: "Admin", isSystem: true, isActive: true, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") },
  { id: "00000000-0000-4000-8000-000000000002", name: "SUPER_ADMIN", description: "Full access", isSystem: true, isActive: true, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") },
  { id: "00000000-0000-4000-8000-000000000003", name: "TEST_MANAGER", description: "Test role", isSystem: false, isActive: true, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") },
];
const permissionRows = [
  { id: "10000000-0000-4000-8000-000000000001", key: "ROLE_MANAGE", description: "Manage roles" },
  { id: "10000000-0000-4000-8000-000000000002", key: "DISCOVERY_VIEW", description: "View Discoveries" },
  { id: "10000000-0000-4000-8000-000000000003", key: "AUDIT_VIEW", description: "View Audit" },
];
const rolePermissionRows = new Map<string, Set<string>>([
  [roleRows[0]!.id, new Set([permissionRows[1]!.id])],
  [roleRows[1]!.id, new Set(permissionRows.map(({ id }) => id))],
  [roleRows[2]!.id, new Set([permissionRows[0]!.id])],
]);
const actorRoleRows = new Map<string, string[]>([["actor", [roleRows[2]!.id]]]);
const actor = (permissions: string[] = ["ROLE_MANAGE"]): AuthUser => ({ id: "actor", name: "Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [{ id: roleRows[2]!.id, name: "TEST_MANAGER" }], permissions });
const unauthorized = actor(["USER_EDIT", "USER_CREATE", "USER_DISABLE"]);

class FakeRoleDatabase {
  roles = structuredClone(roleRows);
  permissions = structuredClone(permissionRows);
  assignments = new Map([...rolePermissionRows].map(([id, values]) => [id, new Set(values)]));
  userRoles = new Map([...actorRoleRows].map(([id, values]) => [id, [...values]]));
  audits: Array<Record<string, unknown>> = [];
  nextRole = 10;
  readonly client: PrismaClient;

  constructor() {
    const roleApi = {
      findMany: async (args: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
        const search = (args.where?.OR as Array<Record<string, { contains: string }>> | undefined)?.[0]?.name?.contains?.toLowerCase();
        let matches = this.roles.filter((role) => {
          if (args.where?.isActive !== undefined && role.isActive !== args.where.isActive) return false;
          if (search && !`${role.name} ${role.description ?? ""}`.toLowerCase().includes(search)) return false;
          return true;
        }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        const skip = args.skip ?? 0;
        matches = matches.slice(skip, skip + (args.take ?? 100));
        return matches.map((role) => ({ ...role, _count: { rolePermissions: this.assignments.get(role.id)?.size ?? 0, userRoles: [...this.userRoles.values()].filter((ids) => ids.includes(role.id)).length } }));
      },
      count: async () => this.roles.length,
      findUnique: async ({ where }: { where: { id: string } }) => {
        const role = this.roles.find((candidate) => candidate.id === where.id);
        if (!role) return null;
        const permissions = [...(this.assignments.get(role.id) ?? [])].map((id) => this.permissions.find((permission) => permission.id === id)!).filter(Boolean);
        return { ...role, _count: { userRoles: [...this.userRoles.values()].filter((ids) => ids.includes(role.id)).length }, rolePermissions: permissions.map((permission) => ({ permissionId: permission.id, permission })) };
      },
      create: async ({ data }: { data: { name: string; description: string | null; isSystem: false; isActive: true } }) => {
        if (this.roles.some((role) => role.name === data.name)) throw Object.assign(new Error("unique"), { code: "P2002" });
        const now = new Date();
        const role = { id: `00000000-0000-4000-8000-${String(this.nextRole++).padStart(12, "0")}`, ...data, createdAt: now, updatedAt: now };
        this.roles.push(role); this.assignments.set(role.id, new Set());
        return role;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const role = this.roles.find((candidate) => candidate.id === where.id)!;
        Object.assign(role, data, { updatedAt: new Date() });
        return role;
      },
    };
    const tx = {
      user: { findUnique: async ({ where }: { where: { id: string } }) => {
        const assigned = this.userRoles.get(where.id) ?? [];
        return { id: where.id, name: "Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: assigned.map((id) => {
          const role = this.roles.find((candidate) => candidate.id === id)!;
          return { role: { id: role.id, name: role.name, isActive: role.isActive, rolePermissions: [...(this.assignments.get(id) ?? [])].map((permissionId) => ({ permission: { key: this.permissions.find((permission) => permission.id === permissionId)?.key } })) } };
        }) };
      } },
      role: roleApi,
      permission: {
        findMany: async ({ where }: { where?: { id?: { in: string[] } } } = {}) => where?.id ? this.permissions.filter(({ id }) => where.id!.in.includes(id)) : [...this.permissions],
      },
      rolePermission: {
        deleteMany: async ({ where }: { where: { roleId: string; permissionId: { in: string[] } } }) => {
          const set = this.assignments.get(where.roleId)!; where.permissionId.in.forEach((id) => set.delete(id)); return { count: where.permissionId.in.length };
        },
        createMany: async ({ data }: { data: Array<{ roleId: string; permissionId: string }> }) => { for (const row of data) this.assignments.get(row.roleId)!.add(row.permissionId); return { count: data.length }; },
      },
      auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { this.audits.push(data); return { id: "audit" }; } },
    };
    this.client = { ...tx, $transaction: async <T>(callback: (client: typeof tx) => Promise<T>) => callback(tx) } as unknown as PrismaClient;
  }
}

test("Role list/detail are permission-gated and return safe counts and catalog assignments", async () => {
  const db = new FakeRoleDatabase();
  const result = await listRoles(db.client, actor(), { search: "test" });
  assert.equal(result.roles.length, 1);
  assert.equal(result.roles[0]?.name, "TEST_MANAGER");
  assert.equal(result.roles[0]?.permissionCount, 1);
  assert.equal((await getRole(db.client, actor(), roleRows[2]!.id)).permissions[0]?.key, "ROLE_MANAGE");
  await assert.rejects(listRoles(db.client, unauthorized), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
  await assert.rejects(getRole(db.client, unauthorized, roleRows[2]!.id), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
});

test("Role creation accepts only custom names and does not create Permissions", async () => {
  const db = new FakeRoleDatabase();
  const created = await createRole(db.client, actor(), { name: " field_operator ", description: "Temporary" });
  assert.equal(created.name, "FIELD_OPERATOR");
  assert.equal(created.isSystem, false);
  assert.equal(db.audits[0]?.action, "ROLE_CREATED");
  assert.equal(db.permissions.length, permissionRows.length);
  await assert.rejects(createRole(db.client, actor(), { name: "SUPER_ADMIN" }), (error) => error instanceof AuthError && error.code === "ROLE_SYSTEM_MANAGED");
  await assert.rejects(createRole(db.client, unauthorized, { name: "OTHER_ROLE" }), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
});

test("custom Role metadata and activation are audited; seeded Role metadata and canonical Super Admin stay protected", async () => {
  const db = new FakeRoleDatabase();
  await updateRole(db.client, actor(), roleRows[2]!.id, { description: "Updated" });
  await assert.rejects(updateRole(db.client, actor(), roleRows[0]!.id, { description: "Changed" }), (error) => error instanceof AuthError && error.code === "ROLE_SYSTEM_MANAGED");
  await assert.rejects(updateRole(db.client, actor(), roleRows[1]!.id, { isActive: false }), (error) => error instanceof AuthError && error.code === "ROLE_SYSTEM_MANAGED");
  await updateRole(db.client, actor(), roleRows[2]!.id, { isActive: false });
  assert.deepEqual(db.audits.map(({ action }) => action), ["ROLE_UPDATED", "ROLE_DISABLED"]);
});

test("permission replacement validates catalog IDs, deduplicates changes, audits keys, and protects SUPER_ADMIN", async () => {
  const db = new FakeRoleDatabase();
  const before = [...db.assignments.get(roleRows[1]!.id)!];
  await assert.rejects(replaceRolePermissions(db.client, actor(), roleRows[1]!.id, []), (error) => error instanceof AuthError && error.code === "ROLE_SYSTEM_MANAGED");
  await assert.rejects(replaceRolePermissions(db.client, actor(), roleRows[2]!.id, ["invalid-id"]), AuthError);
  await assert.rejects(replaceRolePermissions(db.client, actor(), roleRows[2]!.id, [permissionRows[1]!.id, permissionRows[1]!.id]), AuthError);
  await assert.rejects(replaceRolePermissions(db.client, unauthorized, roleRows[2]!.id, []), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
  assert.deepEqual([...db.assignments.get(roleRows[1]!.id)!], before);
  const result = await replaceRolePermissions(db.client, actor(), roleRows[2]!.id, [permissionRows[1]!.id, permissionRows[2]!.id, permissionRows[2]!.id].slice(0, 2));
  assert.deepEqual(result.added, ["AUDIT_VIEW", "DISCOVERY_VIEW"]);
  assert.deepEqual(result.removed, ["ROLE_MANAGE"]);
  assert.equal(db.audits.at(-1)?.action, "ROLE_PERMISSIONS_UPDATED");
  const metadata = db.audits.at(-1)?.metadata as { addedPermissionKeys: string[]; removedPermissionKeys: string[] };
  assert.deepEqual(metadata.addedPermissionKeys, ["AUDIT_VIEW", "DISCOVERY_VIEW"]);
  assert.deepEqual(metadata.removedPermissionKeys, ["ROLE_MANAGE"]);
});

test("Role administrator may deliberately revoke their future ROLE_MANAGE; later calls re-resolve and deny", async () => {
  const db = new FakeRoleDatabase();
  await replaceRolePermissions(db.client, actor(), roleRows[2]!.id, [permissionRows[1]!.id]);
  await assert.rejects(createRole(db.client, actor(), { name: "OTHER_ROLE" }), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
});

test("Permission catalog is read from the database and grouped without creating entries", async () => {
  const db = new FakeRoleDatabase();
  const result = await listPermissions(db.client, actor());
  assert.equal(result.groups.flatMap(({ permissions }) => permissions).length, 3);
  assert.ok(result.groups.some(({ name }) => name === "Roles"));
  assert.equal(db.permissions.length, permissionRows.length);
});

test("Role mutation routes reject invalid origins before database access", async (context) => {
  const cases = [
    { name: "create", run: () => createRoleRoute(new Request("http://localhost/api/roles", { method: "POST", body: JSON.stringify({ name: "OTHER_ROLE" }) })) },
    { name: "edit", run: () => updateRoleRoute(new Request("http://localhost/api/roles/id", { method: "PATCH", body: JSON.stringify({ description: "x" }) }), { params: Promise.resolve({ id: roleRows[2]!.id }) }) },
    { name: "permissions", run: () => updateRolePermissionsRoute(new Request("http://localhost/api/roles/id/permissions", { method: "PUT", body: JSON.stringify({ permissionIds: [] }) }), { params: Promise.resolve({ id: roleRows[2]!.id }) }) },
  ];
  for (const item of cases) await context.test(item.name, async () => { const response = await item.run(); assert.equal(response.status, 403); });
});

 test("Role listing route rejects unauthenticated callers", async () => {
  const response = await listRolesRoute(new Request("http://localhost/api/roles"));
  assert.equal(response.status, 401);
});

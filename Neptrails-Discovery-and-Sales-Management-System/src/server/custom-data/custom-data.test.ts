import assert from "node:assert/strict";
import test from "node:test";

import { CustomRelationType, Prisma, type PrismaClient } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import { createCustomField, createCustomRecord, createCustomRelationValue, createCustomTable, listCustomRecords, listCustomTables, updateCustomField, updateCustomRecord } from "./custom-data";

const TABLE_ID = "00000000-0000-4000-8000-000000000801";
const RELATION_ID = "00000000-0000-4000-8000-000000000802";
const SOURCE_ID = "00000000-0000-4000-8000-000000000803";
const TARGET_ID = "00000000-0000-4000-8000-000000000804";
const ALL = ["CUSTOM_TABLE_VIEW", "CUSTOM_TABLE_CREATE", "CUSTOM_FIELD_VIEW", "CUSTOM_FIELD_CREATE", "CUSTOM_FIELD_EDIT", "CUSTOM_RECORD_VIEW", "CUSTOM_RECORD_CREATE", "CUSTOM_RECORD_EDIT", "CUSTOM_RELATION_CREATE", "DELETED_ITEMS_RESTORE"];

function actor(permissions = ALL): AuthUser {
  return { id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [{ id: "role", name: "DATA_MANAGER" }], permissions };
}

function effectiveUser() {
  return { id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role", name: "DATA_MANAGER", isActive: true, rolePermissions: ALL.map((key) => ({ permission: { key } })) } }] };
}

test("Custom Table list is paginated and permission-scoped", async () => {
  const calls: unknown[] = [];
  const client = { customTable: { findMany: async (input: unknown) => { calls.push(input); return []; }, count: async () => 0 } } as unknown as PrismaClient;
  await assert.rejects(listCustomTables(client, actor([])), AuthError);
  const result = await listCustomTables(client, actor(), { page: 2, search: "Everest" });
  assert.deepEqual(result.pagination, { page: 2, pageSize: 25, total: 0, totalPages: 0 });
  assert.match(JSON.stringify(calls[0]), /Everest/);
  assert.equal(JSON.stringify(calls[0]).includes("deletedAt"), true);
});

test("creating a Custom Table writes metadata and audit only, with no physical DDL", async () => {
  const actions: string[] = [];
  const tx = {
    user: { findUnique: async () => effectiveUser() },
    customTable: { create: async ({ data }: { data: { slug: string; name: string; createdById: string } }) => { actions.push("customTable.create"); assert.equal(data.slug, "vendors"); assert.equal(data.createdById, "actor"); return { id: TABLE_ID, name: data.name, slug: data.slug }; } },
    auditLog: { create: async ({ data }: { data: { action: string } }) => { actions.push("auditLog.create"); assert.equal(data.action, "CUSTOM_TABLE_CREATED"); return { id: "audit" }; } },
    $executeRaw: async () => { throw new Error("Unexpected SQL"); },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await createCustomTable(client, actor(), { name: " Vendors ", slug: "Vendors" });
  assert.deepEqual(actions, ["customTable.create", "auditLog.create"]);
});

test("a soft-deleted Field key stays reserved by the existing unique constraint", async () => {
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customField: { create: async () => { throw new Prisma.PrismaClientKnownRequestError("Unique constraint", { code: "P2002", clientVersion: "6.12.0" }); } },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await assert.rejects(createCustomField(client, actor(), TABLE_ID, { key: "legacy_code", label: "Legacy Code", fieldType: "TEXT" }), (error) => error instanceof AuthError && error.code === "CUSTOM_FIELD_KEY_EXISTS");
});

test("editing a Field label does not rewrite its stable key", async () => {
  let updateData: Record<string, unknown> | null = null;
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customField: { findFirst: async () => ({ id: "field", key: "stable_key", label: "Old", fieldType: "TEXT", configuration: {}, defaultValue: null }), update: async ({ data }: { data: Record<string, unknown> }) => { updateData = data; return { id: "field", key: "stable_key", label: data.label }; } },
    auditLog: { create: async () => ({ id: "audit" }) },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await updateCustomField(client, actor(), TABLE_ID, "field", { label: "New" });
  assert.equal((updateData as Record<string, unknown> | null)?.label, "New");
  assert.equal(Object.hasOwn(updateData ?? {}, "key"), false);
});

test("Record creation validates JSON, checks unique Fields, and audits only keys", async () => {
  const audits: unknown[] = [];
  const fields = [{ key: "vendor_name", label: "Vendor Name", fieldType: "TEXT", isRequired: true, isUnique: true, defaultValue: null, configuration: {}, deletedAt: null }];
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customField: { findMany: async () => fields },
    customRecord: { findFirst: async () => null, create: async ({ data }: { data: { data: unknown; createdById: string } }) => { assert.deepEqual(data.data, { vendor_name: "Everest" }); assert.equal(data.createdById, "actor"); return { id: SOURCE_ID, data: data.data }; } },
    auditLog: { create: async ({ data }: { data: unknown }) => { audits.push(data); return { id: "audit" }; } },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await createCustomRecord(client, actor(), TABLE_ID, { vendor_name: "Everest" });
  assert.equal(JSON.stringify(audits[0]).includes("Everest"), false);
  await assert.rejects(createCustomRecord(client, actor(), TABLE_ID, { unknown: "x" }), AuthError);
});

test("Record edit preserves historical deleted-Field JSON without revalidating it", async () => {
  let saved: Record<string, unknown> | null = null;
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customField: { findMany: async () => [{ key: "vendor_name", label: "Vendor Name", fieldType: "TEXT", isRequired: true, isUnique: false, defaultValue: null, configuration: {}, deletedAt: null }] },
    customRecord: { findFirst: async () => ({ id: SOURCE_ID, data: { vendor_name: "Old", legacy_code: "A12" } }), update: async ({ data }: { data: { data: Record<string, unknown> } }) => { saved = data.data; return { id: SOURCE_ID, data: saved }; } },
    auditLog: { create: async () => ({ id: "audit" }) },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await updateCustomRecord(client, actor(), TABLE_ID, SOURCE_ID, { vendor_name: "New" });
  assert.deepEqual(saved, { vendor_name: "New", legacy_code: "A12" });
});

test("Record list uses bounded pagination and fixed JSON paths from approved searchable Fields", async () => {
  let query: unknown;
  const client = { customTable: { findFirst: async () => ({ id: TABLE_ID }) }, customField: { findMany: async () => [{ key: "vendor_name" }] }, customRecord: { findMany: async (input: unknown) => { query = input; return []; }, count: async () => 0 } } as unknown as PrismaClient;
  await listCustomRecords(client, actor(), TABLE_ID, { page: 3, search: "Lodge" });
  assert.match(JSON.stringify(query), /vendor_name/);
  assert.match(JSON.stringify(query), /"skip":50/);
  assert.equal(JSON.stringify(query).includes("$queryRaw"), false);
});

test("Record filtering accepts only filterable metadata Fields and validated exact values", async () => {
  let query: unknown;
  const client = {
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customField: { findFirst: async ({ where }: { where: { key: string } }) => where.key === "guest_count" ? { key: "guest_count", label: "Guest Count", fieldType: "INTEGER", configuration: {} } : null },
    customRecord: { findMany: async (input: unknown) => { query = input; return []; }, count: async () => 0 },
  } as unknown as PrismaClient;
  await listCustomRecords(client, actor(), TABLE_ID, { filterKey: "guest_count", filterValue: "12" });
  assert.match(JSON.stringify(query), /"path":\["guest_count"\],"equals":12/);
  await assert.rejects(listCustomRecords(client, actor(), TABLE_ID, { filterKey: "guest_count", filterValue: "not-a-number" }), AuthError);
  await assert.rejects(listCustomRecords(client, actor(), TABLE_ID, { filterKey: "private_field", filterValue: "secret" }), AuthError);
});

test("an exact soft-deleted relation pair is restored with the same ID and no new row", async () => {
  let created = false;
  let restored = false;
  const deletedAt = new Date();
  const purgeAfter = new Date(Date.now() + 86_400_000);
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customRelation: { findUnique: async () => ({ id: RELATION_ID, sourceTableId: TABLE_ID, targetTableId: TABLE_ID, relationType: CustomRelationType.MANY_TO_MANY, deletedAt: null, isActive: true }), findFirst: async () => ({ id: RELATION_ID, sourceTableId: TABLE_ID, targetTableId: TABLE_ID, relationType: CustomRelationType.MANY_TO_MANY, sourceTable: { deletedAt: null, isActive: true }, targetTable: { deletedAt: null, isActive: true } }) },
    customRecord: { findFirst: async () => ({ id: SOURCE_ID }), findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, tableId: TABLE_ID, deletedAt: null }) },
    customRelationValue: { findUnique: async () => ({ id: "old-link", relationId: RELATION_ID, sourceRecordId: SOURCE_ID, targetRecordId: TARGET_ID, deletedAt, purgeAfter, deletedById: "actor", updatedAt: new Date() }), findFirst: async () => null, update: async () => { restored = true; return { id: "old-link" }; }, create: async () => { created = true; return { id: "new-link" }; } },
    deletionRecord: { findFirst: async () => ({ id: "deletion", entityType: "CustomRelationValue", entityId: "old-link", displayName: "Old link", deletionGroupId: null, deletedAt, purgeAfter, restoredAt: null, permanentlyDeletedAt: null }), update: async () => ({ id: "deletion" }) },
    auditLog: { create: async () => ({ id: "audit" }) },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  const result = await createCustomRelationValue(client, actor(), TABLE_ID, RELATION_ID, SOURCE_ID, TARGET_ID);
  assert.deepEqual(result, { id: "old-link", sourceRecordId: SOURCE_ID, targetRecordId: TARGET_ID, restored: true });
  assert.equal(restored, true);
  assert.equal(created, false);
});

test("Relation links reject duplicate active pairs and cross-table records", async () => {
  const tx = {
    $executeRaw: async () => 1,
    user: { findUnique: async () => effectiveUser() },
    customRelation: { findUnique: async () => ({ sourceTableId: TABLE_ID, targetTableId: TABLE_ID }), findFirst: async () => ({ id: RELATION_ID, sourceTableId: TABLE_ID, targetTableId: TABLE_ID, relationType: CustomRelationType.ONE_TO_ONE, sourceTable: { deletedAt: null, isActive: true }, targetTable: { deletedAt: null, isActive: true } }) },
    customRecord: { findFirst: async () => ({ id: SOURCE_ID }) },
    customRelationValue: { findUnique: async () => ({ id: "existing", deletedAt: null }), findFirst: async () => null },
  };
  const client = { $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaClient;
  await assert.rejects(createCustomRelationValue(client, actor(), TABLE_ID, RELATION_ID, SOURCE_ID, TARGET_ID), (error) => error instanceof AuthError && error.code === "CUSTOM_RELATION_VALUE_EXISTS");
  await assert.rejects(createCustomRelationValue(client, actor(), "00000000-0000-4000-8000-000000000899", RELATION_ID, SOURCE_ID, TARGET_ID), AuthError);
});

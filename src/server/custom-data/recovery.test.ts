import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { preflightRestore, restoreDeletedItem, softDeleteEntity, softDeleteGroup } from "@/server/deletion/recoverable-deletion";

const TABLE_ID = "00000000-0000-4000-8000-000000000901";
const FIELD_A = "00000000-0000-4000-8000-000000000902";
const FIELD_B = "00000000-0000-4000-8000-000000000903";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const actor: AuthUser = { id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions: ["CUSTOM_FIELD_DELETE", "DELETED_ITEMS_RESTORE", "DELETED_ITEMS_VIEW"] };

type Field = { id: string; tableId: string; key: string; label: string; deletedAt: Date | null; deletedById: string | null; purgeAfter: Date | null; updatedAt: Date };
type RecordRow = { id: string; entityType: string; entityId: string; displayName: string; deletionGroupId: string | null; deletedAt: Date; purgeAfter: Date; restoredAt: Date | null; permanentlyDeletedAt: Date | null };

class FakeRecoveryDatabase {
  fields = new Map<string, Field>([
    [FIELD_A, { id: FIELD_A, tableId: TABLE_ID, key: "name", label: "Name", deletedAt: null, deletedById: null, purgeAfter: null, updatedAt: NOW }],
    [FIELD_B, { id: FIELD_B, tableId: TABLE_ID, key: "code", label: "Code", deletedAt: null, deletedById: null, purgeAfter: null, updatedAt: NOW }],
  ]);
  records: RecordRow[] = [];
  group: { id: string; restoredAt: Date | null } | null = null;
  audits: Array<Record<string, unknown>> = [];
  failAudit = false;
  tableActive = true;
  readonly client: PrismaClient;

  constructor() {
    const tx = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => ({ id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role", name: "DATA_MANAGER", isActive: true, rolePermissions: actor.permissions.map((key) => ({ permission: { key } })) } }] }) },
      customTable: { findFirst: async () => this.tableActive ? { id: TABLE_ID } : null },
      customField: {
        findUnique: async ({ where }: { where: { id: string } }) => this.fields.get(where.id) ?? null,
        findFirst: async ({ where }: { where: { id?: { not: string }; key?: string } }) => where.key ? [...this.fields.values()].find((field) => field.id !== where.id?.not && field.key === where.key && !field.deletedAt) ?? null : null,
        update: async ({ where, data }: { where: { id: string }; data: Partial<Field> }) => { const field = this.fields.get(where.id)!; Object.assign(field, data); return { id: field.id }; },
      },
      deletionRecord: {
        findFirst: async ({ where }: { where: { entityType: string; entityId: string; restoredAt: null } }) => this.records.find((record) => record.entityType === where.entityType && record.entityId === where.entityId && !record.restoredAt) ?? null,
        findUnique: async ({ where }: { where: { id: string } }) => this.records.find((record) => record.id === where.id) ?? null,
        findMany: async ({ where }: { where: { deletionGroupId: string } }) => this.records.filter((record) => record.deletionGroupId === where.deletionGroupId),
        create: async ({ data }: { data: Omit<RecordRow, "id" | "restoredAt" | "permanentlyDeletedAt"> }) => { const record: RecordRow = { ...data, id: `deletion-${this.records.length + 1}`, restoredAt: null, permanentlyDeletedAt: null }; this.records.push(record); return { id: record.id }; },
        update: async ({ where, data }: { where: { id: string }; data: Partial<RecordRow> }) => { const record = this.records.find((item) => item.id === where.id)!; Object.assign(record, data); return { id: record.id }; },
      },
      deletionGroup: {
        create: async () => { this.group = { id: "group-1", restoredAt: null }; return { id: "group-1" }; },
        findUnique: async () => this.group,
        update: async ({ data }: { data: { restoredAt: Date } }) => { this.group!.restoredAt = data.restoredAt; return { id: "group-1" }; },
      },
      auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { if (this.failAudit) throw new Error("Audit failure"); this.audits.push(data); return { id: "audit" }; } },
    };
    this.client = { ...tx, $transaction: async <T>(callback: (transaction: typeof tx) => Promise<T>) => {
      const state = structuredClone({ fields: [...this.fields], records: this.records, group: this.group, audits: this.audits });
      try { return await callback(tx); }
      catch (error) { this.fields = new Map(state.fields); this.records = state.records; this.group = state.group; this.audits = state.audits; throw error; }
    } } as unknown as PrismaClient;
  }
}

test("Custom Field deletion creates a recovery record and restores the same ID", async () => {
  const db = new FakeRecoveryDatabase();
  const deletion = await softDeleteEntity(db.client, actor, { entityType: "CustomField", entityId: FIELD_A, tableId: TABLE_ID }, NOW);
  assert.equal(deletion.entityId, FIELD_A);
  assert.equal(deletion.purgeAfter.toISOString(), "2026-11-05T10:00:00.000Z");
  assert.equal(db.fields.get(FIELD_A)?.deletedAt?.toISOString(), NOW.toISOString());
  assert.equal(db.records.length, 1);
  assert.equal(db.audits[0]?.action, "CUSTOM_FIELD_DELETED");
  const restored = await restoreDeletedItem(db.client, actor, deletion.deletionRecordId, new Date(NOW.getTime() + 1000));
  assert.equal(restored.restored[0]?.entityId, FIELD_A);
  assert.equal(db.fields.get(FIELD_A)?.deletedAt, null);
  assert.equal(db.records[0]?.restoredAt instanceof Date, true);
  assert.equal(db.audits.at(-1)?.action, "CUSTOM_FIELD_RESTORED");
});

test("Custom Field restore refuses a missing or deleted parent and leaves deletion intact", async () => {
  const db = new FakeRecoveryDatabase();
  const deletion = await softDeleteEntity(db.client, actor, { entityType: "CustomField", entityId: FIELD_A, tableId: TABLE_ID }, NOW);
  db.tableActive = false;
  await assert.rejects(restoreDeletedItem(db.client, actor, deletion.deletionRecordId, new Date(NOW.getTime() + 1000)), (error) => error instanceof AuthError && error.code === "RESTORE_CONFLICT");
  assert.ok(db.fields.get(FIELD_A)?.deletedAt);
  assert.equal(db.records[0]?.restoredAt, null);
});

test("group restore preflights all Custom Fields and restores none when one conflicts", async () => {
  const db = new FakeRecoveryDatabase();
  const deletions = await softDeleteGroup(db.client, actor, { groupType: "CUSTOM_FIELDS", targets: [{ entityType: "CustomField", entityId: FIELD_A, tableId: TABLE_ID }, { entityType: "CustomField", entityId: FIELD_B, tableId: TABLE_ID }] }, NOW);
  assert.equal(deletions.length, 2);
  db.tableActive = false;
  await assert.rejects(restoreDeletedItem(db.client, actor, deletions[0]!.deletionRecordId, new Date(NOW.getTime() + 1000)), AuthError);
  assert.ok(db.fields.get(FIELD_A)?.deletedAt);
  assert.ok(db.fields.get(FIELD_B)?.deletedAt);
  assert.equal(db.group?.restoredAt, null);
});

test("Custom Field deletion rolls back if its audit write fails", async () => {
  const db = new FakeRecoveryDatabase();
  db.failAudit = true;
  await assert.rejects(softDeleteEntity(db.client, actor, { entityType: "CustomField", entityId: FIELD_A, tableId: TABLE_ID }, NOW));
  assert.equal(db.fields.get(FIELD_A)?.deletedAt, null);
  assert.equal(db.records.length, 0);
});

test("Relation link restore preflight rejects an unavailable target record", async () => {
  const deletedAt = NOW;
  const purgeAfter = new Date(NOW.getTime() + 30 * 86_400_000);
  const tx = {
    customTable: { findFirst: async () => ({ id: TABLE_ID }) },
    customRelationValue: { findUnique: async () => ({ id: "link", relationId: "relation", sourceRecordId: "source", targetRecordId: "target", deletedAt, deletedById: "actor", purgeAfter, updatedAt: NOW }), findFirst: async () => null },
    customRelation: { findUnique: async () => ({ id: "relation", sourceTableId: TABLE_ID, targetTableId: TABLE_ID, relationType: "MANY_TO_MANY", deletedAt: null, isActive: true }) },
    customRecord: { findUnique: async ({ where }: { where: { id: string } }) => where.id === "target" ? null : { id: "source", tableId: TABLE_ID, deletedAt: null } },
  };
  await assert.rejects(preflightRestore(tx as never, [{ id: "deletion", entityType: "CustomRelationValue", entityId: "link", displayName: "Link", deletionGroupId: null, deletedAt, deletedById: "actor", purgeAfter, restoredAt: null, permanentlyDeletedAt: null }], new Date(NOW.getTime() + 1000), false), (error) => error instanceof AuthError && error.code === "RESTORE_CONFLICT");
});

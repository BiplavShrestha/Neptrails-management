import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryStatus,
  DiscoveryTaskStatus,
  type PrismaClient,
} from "@prisma/client";

import * as deletedItemsRoute from "@/app/api/deleted-items/route";
import * as restoreRoute from "@/app/api/deleted-items/[id]/restore/route";
import * as discoveryDeleteRoute from "@/app/api/discoveries/[id]/delete/route";
import * as noteDeleteRoute from "@/app/api/discoveries/[id]/notes/[noteId]/delete/route";
import * as taskDeleteRoute from "@/app/api/discoveries/[id]/tasks/[taskId]/delete/route";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  getPurgeDryRun,
  listDeletedItems,
  recoveryDeadline,
  restoreDeletedItem,
  softDeleteEntity,
  softDeleteGroup,
} from "./recoverable-deletion";

const ACTOR_ID = "00000000-0000-4000-8000-000000000610";
const DISCOVERY_ID = "00000000-0000-4000-8000-000000000611";
const TASK_ID = "00000000-0000-4000-8000-000000000612";
const NOTE_ID = "00000000-0000-4000-8000-000000000613";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const ALL_PERMISSIONS = [
  "DISCOVERY_DELETE",
  "DISCOVERY_RESTORE",
  "TASK_DELETE",
  "DISCOVERY_INTERNAL_NOTE_DELETE",
  "DELETED_ITEMS_VIEW",
  "DELETED_ITEMS_RESTORE",
];

type SoftState = {
  deletedAt: Date | null;
  deletedById: string | null;
  purgeAfter: Date | null;
  updatedAt: Date;
};

type DiscoveryRow = SoftState & {
  id: string;
  propertyName: string | null;
  name: string | null;
  finalpointFid: string | null;
  status: DiscoveryStatus;
  ownerName: string | null;
};

type TaskRow = SoftState & {
  id: string;
  discoveryId: string;
  title: string;
  status: DiscoveryTaskStatus;
  dueAt: Date | null;
  completedAt: Date | null;
  completionNote: string | null;
};

type NoteRow = SoftState & {
  id: string;
  discoveryId: string;
  noteType: string | null;
  content: string;
  createdById: string | null;
  updatedById: string | null;
};

type DeletionRecordRow = {
  id: string;
  entityType: string;
  entityId: string;
  displayName: string | null;
  deletionGroupId: string | null;
  deletedById: string | null;
  deletedAt: Date;
  purgeAfter: Date;
  restoredById: string | null;
  restoredAt: Date | null;
  permanentlyDeletedAt: Date | null;
  metadata: unknown;
};

type DeletionGroupRow = {
  id: string;
  groupType: string;
  description: string | null;
  createdById: string | null;
  restoredById: string | null;
  restoredAt: Date | null;
};

class Mutex {
  private tail = Promise.resolve();
  async run<T>(callback: () => Promise<T>) {
    const preceding = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    await preceding;
    try { return await callback(); } finally { release(); }
  }
}

class FakeDeletionDatabase {
  actorPermissions = [...ALL_PERMISSIONS];
  discovery: DiscoveryRow = {
    id: DISCOVERY_ID,
    propertyName: "Recovery Lodge",
    name: "Recovery",
    finalpointFid: "fid-1",
    status: DiscoveryStatus.INTERESTED,
    ownerName: "Original Owner",
    deletedAt: null,
    deletedById: null,
    purgeAfter: null,
    updatedAt: new Date("2026-10-01T00:00:00.000Z"),
  };
  tasks: TaskRow[] = [{
    id: TASK_ID,
    discoveryId: DISCOVERY_ID,
    title: "Completed follow-up",
    status: DiscoveryTaskStatus.COMPLETED,
    dueAt: new Date("2026-09-30T00:00:00.000Z"),
    completedAt: new Date("2026-10-01T02:00:00.000Z"),
    completionNote: "Original completion",
    deletedAt: null,
    deletedById: null,
    purgeAfter: null,
    updatedAt: new Date("2026-10-01T02:00:00.000Z"),
  }];
  notes: NoteRow[] = [{
    id: NOTE_ID,
    discoveryId: DISCOVERY_ID,
    noteType: "Private",
    content: "Original internal content",
    createdById: ACTOR_ID,
    updatedById: ACTOR_ID,
    deletedAt: null,
    deletedById: null,
    purgeAfter: null,
    updatedAt: new Date("2026-10-01T03:00:00.000Z"),
  }];
  deletionRecords: DeletionRecordRow[] = [];
  deletionGroups: DeletionGroupRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  lockKeys: string[] = [];
  failDeletionRecord = false;
  failAudit = false;
  readonly client: PrismaClient;
  private readonly mutex = new Mutex();

  constructor() {
    const transaction = {
      contactCallExtractionRequest: { updateMany: async () => ({ count: 0 }) },
      $executeRaw: async (_query: TemplateStringsArray, ...values: unknown[]) => {
        this.lockKeys.push(String(values[0]));
        return 1;
      },
      user: {
        findUnique: async () => this.actorRecord(),
        findMany: async () => [{ id: ACTOR_ID, name: "Recovery Admin", email: "recovery@example.com" }],
      },
      discovery: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === this.discovery.id ? structuredClone(this.discovery) : null,
        findFirst: async ({ where }: { where: { id: string; deletedAt?: null } }) =>
          where.id === this.discovery.id &&
          (where.deletedAt !== null || this.discovery.deletedAt === null)
            ? { id: this.discovery.id }
            : null,
        update: async ({ data }: { data: Partial<DiscoveryRow> }) => {
          Object.assign(this.discovery, data);
          return { id: this.discovery.id };
        },
      },
      discoveryTask: this.entityDelegate(this.tasks),
      discoveryNote: this.entityDelegate(this.notes),
      deletionGroup: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: DeletionGroupRow = {
            id: `00000000-0000-4000-8000-${String(this.deletionGroups.length + 700).padStart(12, "0")}`,
            groupType: data.groupType as string,
            description: (data.description as string | null) ?? null,
            createdById: data.createdById as string,
            restoredById: null,
            restoredAt: null,
          };
          this.deletionGroups.push(row);
          return { id: row.id };
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const row = this.deletionGroups.find(({ id }) => id === where.id);
          return row ? structuredClone(row) : null;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<DeletionGroupRow> }) => {
          const row = this.deletionGroups.find(({ id }) => id === where.id)!;
          Object.assign(row, data);
          return { id: row.id };
        },
      },
      deletionRecord: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failDeletionRecord) throw new Error("Simulated DeletionRecord failure.");
          const row: DeletionRecordRow = {
            id: `00000000-0000-4000-8000-${String(this.deletionRecords.length + 800).padStart(12, "0")}`,
            entityType: data.entityType as string,
            entityId: data.entityId as string,
            displayName: (data.displayName as string | null) ?? null,
            deletionGroupId: (data.deletionGroupId as string | null) ?? null,
            deletedById: data.deletedById as string,
            deletedAt: data.deletedAt as Date,
            purgeAfter: data.purgeAfter as Date,
            restoredById: null,
            restoredAt: null,
            permanentlyDeletedAt: null,
            metadata: data.metadata,
          };
          this.deletionRecords.push(row);
          return { id: row.id };
        },
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const row = this.filterDeletionRecords(where)[0];
          return row ? structuredClone(row) : null;
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const row = this.deletionRecords.find(({ id }) => id === where.id);
          return row ? structuredClone(row) : null;
        },
        findMany: async (arguments_: Record<string, unknown>) =>
          this.findDeletionRecords(arguments_),
        count: async ({ where }: { where: Record<string, unknown> }) =>
          this.filterDeletionRecords(where).length,
        update: async ({ where, data }: { where: { id: string }; data: Partial<DeletionRecordRow> }) => {
          const row = this.deletionRecords.find(({ id }) => id === where.id)!;
          Object.assign(row, data);
          return { id: row.id };
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failAudit) throw new Error("Simulated deletion audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) =>
        this.mutex.run(async () => {
          const snapshot = structuredClone({
            discovery: this.discovery,
            tasks: this.tasks,
            notes: this.notes,
            deletionRecords: this.deletionRecords,
            deletionGroups: this.deletionGroups,
            audits: this.audits,
          });
          try { return await callback(transaction); }
          catch (error) {
            this.discovery = snapshot.discovery;
            this.tasks.splice(0, this.tasks.length, ...snapshot.tasks);
            this.notes.splice(0, this.notes.length, ...snapshot.notes);
            this.deletionRecords = snapshot.deletionRecords;
            this.deletionGroups = snapshot.deletionGroups;
            this.audits = snapshot.audits;
            throw error;
          }
        }),
    } as unknown as PrismaClient;
  }

  private entityDelegate<T extends TaskRow | NoteRow>(rows: T[]) {
    return {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const row = rows.find(({ id }) => id === where.id);
        return row ? structuredClone(row) : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<T> }) => {
        const row = rows.find(({ id }) => id === where.id)!;
        Object.assign(row, data);
        return { id: row.id };
      },
    };
  }

  private findDeletionRecords(arguments_: Record<string, unknown>) {
    const distinct = arguments_.distinct as string[] | undefined;
    if (distinct?.includes("entityType")) {
      return [...new Set(this.filterDeletionRecords(arguments_.where as Record<string, unknown>).map(({ entityType }) => entityType))]
        .sort()
        .map((entityType) => ({ entityType }));
    }
    const rows = this.filterDeletionRecords((arguments_.where as Record<string, unknown>) ?? {});
    if ((arguments_.select as Record<string, unknown> | undefined)?.deletedBy) {
      return rows.map((row) => ({
        ...structuredClone(row),
        deletedBy: row.deletedById
          ? { id: ACTOR_ID, name: "Recovery Admin", email: "recovery@example.com" }
          : null,
        deletionGroup: row.deletionGroupId
          ? (() => {
              const group = this.deletionGroups.find(({ id }) => id === row.deletionGroupId)!;
              return {
                id: group.id,
                groupType: group.groupType,
                description: group.description,
                records: this.deletionRecords
                  .filter(({ deletionGroupId }) => deletionGroupId === group.id)
                  .map(({ entityType, purgeAfter, restoredAt, permanentlyDeletedAt }) => ({
                    entityType,
                    purgeAfter,
                    restoredAt,
                    permanentlyDeletedAt,
                  })),
                _count: {
                  records: this.deletionRecords.filter(
                    ({ deletionGroupId }) => deletionGroupId === group.id,
                  ).length,
                },
              };
            })()
          : null,
      }));
    }
    return structuredClone(rows);
  }

  private filterDeletionRecords(where: Record<string, unknown>) {
    return this.deletionRecords.filter((row) => {
      if (where.id && row.id !== where.id) return false;
      if (where.entityType && row.entityType !== where.entityType) return false;
      if (where.entityId && row.entityId !== where.entityId) return false;
      if (where.deletionGroupId && row.deletionGroupId !== where.deletionGroupId) return false;
      if (Object.prototype.hasOwnProperty.call(where, "restoredAt") && row.restoredAt !== where.restoredAt) return false;
      if (Object.prototype.hasOwnProperty.call(where, "permanentlyDeletedAt") && row.permanentlyDeletedAt !== where.permanentlyDeletedAt) return false;
      const purge = where.purgeAfter as { gt?: Date; lte?: Date } | undefined;
      if (purge?.gt && !(row.purgeAfter > purge.gt)) return false;
      if (purge?.lte && !(row.purgeAfter <= purge.lte)) return false;
      return true;
    });
  }

  private actorRecord() {
    return {
      id: ACTOR_ID,
      name: "Recovery Admin",
      email: "recovery@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [{
        role: {
          id: "recovery-role",
          name: "RECOVERY_ADMIN",
          isActive: true,
          rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })),
        },
      }],
    };
  }
}

function actor(permissions = [...ALL_PERMISSIONS]): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Recovery Admin",
    email: "recovery@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [],
    permissions,
  };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

test("central deletion enforces each exact delete and recovery permission", async (context) => {
  await context.test("Discovery delete", () => expectAuthError(
    softDeleteEntity(new FakeDeletionDatabase().client, actor([]), { entityType: "Discovery", entityId: DISCOVERY_ID }, NOW),
    "NOT_AUTHORIZED",
  ));
  await context.test("Task delete", () => expectAuthError(
    softDeleteEntity(new FakeDeletionDatabase().client, actor([]), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW),
    "NOT_AUTHORIZED",
  ));
  await context.test("Note delete", () => expectAuthError(
    softDeleteEntity(new FakeDeletionDatabase().client, actor([]), { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID }, NOW),
    "NOT_AUTHORIZED",
  ));
  await context.test("Deleted Items view", () => expectAuthError(
    listDeletedItems(new FakeDeletionDatabase().client, actor([])),
    "NOT_AUTHORIZED",
  ));
  const database = new FakeDeletionDatabase();
  const deletion = await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW);
  await context.test("restore", () => expectAuthError(
    restoreDeletedItem(database.client, actor(["TASK_DELETE"]), deletion.deletionRecordId, new Date(NOW.getTime() + 1_000)),
    "NOT_AUTHORIZED",
  ));
});

test("Discovery soft delete sets centralized retention metadata, preserves children/history, and audits", async () => {
  const database = new FakeDeletionDatabase();
  const originalUpdatedAt = database.discovery.updatedAt;
  const result = await softDeleteEntity(database.client, actor(), {
    entityType: "Discovery",
    entityId: DISCOVERY_ID,
  }, NOW);

  assert.equal(database.discovery.deletedAt?.toISOString(), NOW.toISOString());
  assert.equal(database.discovery.deletedById, ACTOR_ID);
  assert.equal(database.discovery.purgeAfter?.toISOString(), recoveryDeadline(NOW).toISOString());
  assert.equal(database.discovery.updatedAt.toISOString(), originalUpdatedAt.toISOString());
  assert.equal(result.undoUntil.toISOString(), "2026-10-06T10:00:10.000Z");
  assert.equal(database.deletionRecords.length, 1);
  assert.equal(database.deletionRecords[0]!.entityType, "Discovery");
  assert.equal(database.audits[0]!.action, "DISCOVERY_DELETED");
  assert.equal(database.tasks.length, 1);
  assert.equal(database.tasks[0]!.deletedAt, null);
  assert.equal(database.notes[0]!.deletedAt, null);
  assert.equal(database.lockKeys.includes(`discovery-status:${DISCOVERY_ID}`), true);
});

test("Task and Note soft delete preserve business data, create recovery records, and never hard-delete", async () => {
  const database = new FakeDeletionDatabase();
  const taskState = structuredClone(database.tasks[0]!);
  const noteState = structuredClone(database.notes[0]!);
  await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW);
  await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID }, NOW);

  assert.equal(database.tasks.length, 1);
  assert.equal(database.tasks[0]!.status, taskState.status);
  assert.equal(database.tasks[0]!.completedAt?.toISOString(), taskState.completedAt?.toISOString());
  assert.equal(database.tasks[0]!.completionNote, taskState.completionNote);
  assert.equal(database.notes.length, 1);
  assert.equal(database.notes[0]!.content, noteState.content);
  assert.equal(database.notes[0]!.createdById, noteState.createdById);
  assert.equal(database.deletionRecords.length, 2);
  assert.deepEqual(database.audits.map(({ action }) => action), [
    "DISCOVERY_TASK_DELETED",
    "DISCOVERY_NOTE_DELETED",
  ]);
});

test("repeated delete is rejected without extending retention or duplicating recovery metadata", async () => {
  const database = new FakeDeletionDatabase();
  await softDeleteEntity(database.client, actor(), { entityType: "Discovery", entityId: DISCOVERY_ID }, NOW);
  const deadline = database.discovery.purgeAfter;
  await expectAuthError(
    softDeleteEntity(database.client, actor(), { entityType: "Discovery", entityId: DISCOVERY_ID }, new Date(NOW.getTime() + 86_400_000)),
    "ENTITY_ALREADY_DELETED",
  );
  assert.equal(database.discovery.purgeAfter?.toISOString(), deadline?.toISOString());
  assert.equal(database.deletionRecords.length, 1);
  assert.equal(database.audits.length, 1);
});

test("DeletionRecord or Audit failure rolls back every soft-delete field", async (context) => {
  for (const failure of ["record", "audit"] as const) {
    await context.test(failure, async () => {
      const database = new FakeDeletionDatabase();
      database.failDeletionRecord = failure === "record";
      database.failAudit = failure === "audit";
      await assert.rejects(
        softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW),
        /Simulated/,
      );
      assert.equal(database.tasks[0]!.deletedAt, null);
      assert.equal(database.deletionRecords.length, 0);
      assert.equal(database.audits.length, 0);
    });
  }
});

test("group deletion rolls back every member and group when any audit write fails", async () => {
  const database = new FakeDeletionDatabase();
  database.failAudit = true;
  await assert.rejects(
    softDeleteGroup(
      database.client,
      actor(),
      {
        groupType: "TEST_GROUP",
        targets: [
          { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
          { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID },
        ],
      },
      NOW,
    ),
    /Simulated deletion audit failure/,
  );
  assert.equal(database.tasks[0]!.deletedAt, null);
  assert.equal(database.notes[0]!.deletedAt, null);
  assert.equal(database.deletionGroups.length, 0);
  assert.equal(database.deletionRecords.length, 0);
  assert.equal(database.audits.length, 0);
});

test("restore within the window preserves identity and business state and rejects double restore", async () => {
  const database = new FakeDeletionDatabase();
  const original = structuredClone(database.tasks[0]!);
  const deletion = await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW);
  const result = await restoreDeletedItem(database.client, actor(), deletion.deletionRecordId, new Date(NOW.getTime() + 5_000));

  assert.equal(result.restored[0]!.entityId, TASK_ID);
  assert.equal(database.tasks[0]!.id, original.id);
  assert.equal(database.tasks[0]!.deletedAt, null);
  assert.equal(database.tasks[0]!.status, original.status);
  assert.equal(database.tasks[0]!.dueAt?.toISOString(), original.dueAt?.toISOString());
  assert.equal(database.tasks[0]!.completionNote, original.completionNote);
  assert.equal(database.deletionRecords[0]!.restoredById, ACTOR_ID);
  assert.equal(database.audits.at(-1)!.action, "DISCOVERY_TASK_RESTORED");
  await expectAuthError(
    restoreDeletedItem(database.client, actor(), deletion.deletionRecordId, new Date(NOW.getTime() + 6_000)),
    "RESTORE_NOT_ALLOWED",
  );
});

test("Discovery and Note restore preserve their workflow and historical content", async () => {
  const database = new FakeDeletionDatabase();
  const originalDiscovery = structuredClone(database.discovery);
  const originalNote = structuredClone(database.notes[0]!);
  const discoveryDeletion = await softDeleteEntity(
    database.client,
    actor(),
    { entityType: "Discovery", entityId: DISCOVERY_ID },
    NOW,
  );
  await restoreDeletedItem(
    database.client,
    actor(),
    discoveryDeletion.deletionRecordId,
    new Date(NOW.getTime() + 1_000),
  );
  const noteDeletion = await softDeleteEntity(
    database.client,
    actor(),
    {
      entityType: "DiscoveryNote",
      entityId: NOTE_ID,
      discoveryId: DISCOVERY_ID,
    },
    new Date(NOW.getTime() + 2_000),
  );
  await restoreDeletedItem(
    database.client,
    actor(),
    noteDeletion.deletionRecordId,
    new Date(NOW.getTime() + 3_000),
  );

  assert.equal(database.discovery.id, originalDiscovery.id);
  assert.equal(database.discovery.status, originalDiscovery.status);
  assert.equal(database.discovery.ownerName, originalDiscovery.ownerName);
  assert.equal(database.discovery.updatedAt.toISOString(), originalDiscovery.updatedAt.toISOString());
  assert.equal(database.notes[0]!.id, originalNote.id);
  assert.equal(database.notes[0]!.content, originalNote.content);
  assert.equal(database.notes[0]!.createdById, originalNote.createdById);
  assert.equal(database.notes[0]!.updatedById, originalNote.updatedById);
  assert.equal(database.notes[0]!.updatedAt.toISOString(), originalNote.updatedAt.toISOString());
  assert.deepEqual(
    database.audits.map(({ action }) => action),
    [
      "DISCOVERY_DELETED",
      "DISCOVERY_RESTORED",
      "DISCOVERY_NOTE_DELETED",
      "DISCOVERY_NOTE_RESTORED",
    ],
  );
});

test("restore rejects the exact recovery deadline boundary", async () => {
  const database = new FakeDeletionDatabase();
  const deletion = await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID }, NOW);
  await expectAuthError(
    restoreDeletedItem(database.client, actor(), deletion.deletionRecordId, recoveryDeadline(NOW)),
    "RECOVERY_WINDOW_EXPIRED",
  );
  assert.notEqual(database.notes[0]!.deletedAt, null);
});

test("group restore preflights all members and restores atomically with a group audit", async () => {
  const database = new FakeDeletionDatabase();
  const deletions = await softDeleteGroup(database.client, actor(), {
    groupType: "DISCOVERY_OPERATIONAL_CHILDREN",
    description: "Two related recoverable records",
    targets: [
      { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
      { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID },
    ],
  }, NOW);
  assert.equal(deletions[0]!.deletionGroupId, deletions[1]!.deletionGroupId);
  await restoreDeletedItem(database.client, actor(), deletions[0]!.deletionRecordId, new Date(NOW.getTime() + 1_000));
  assert.equal(database.tasks[0]!.deletedAt, null);
  assert.equal(database.notes[0]!.deletedAt, null);
  assert.equal(database.deletionGroups[0]!.restoredById, ACTOR_ID);
  assert.equal(database.audits.some(({ action }) => action === "DELETION_GROUP_RESTORED"), true);
});

test("one group conflict or expired member prevents every grouped write", async (context) => {
  await context.test("independently restored member", async () => {
    const database = new FakeDeletionDatabase();
    const deletions = await softDeleteGroup(database.client, actor(), {
      groupType: "TEST_GROUP",
      targets: [
        { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
        { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID },
      ],
    }, NOW);
    database.notes[0]!.deletedAt = null;
    database.notes[0]!.deletedById = null;
    database.notes[0]!.purgeAfter = null;
    await expectAuthError(
      restoreDeletedItem(database.client, actor(), deletions[0]!.deletionRecordId, new Date(NOW.getTime() + 1_000)),
      "RESTORE_GROUP_CONFLICT",
    );
    assert.notEqual(database.tasks[0]!.deletedAt, null);
    assert.equal(database.deletionRecords.every(({ restoredAt }) => restoredAt === null), true);
  });

  await context.test("expired member", async () => {
    const database = new FakeDeletionDatabase();
    const deletions = await softDeleteGroup(database.client, actor(), {
      groupType: "TEST_GROUP",
      targets: [
        { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
        { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID },
      ],
    }, NOW);
    database.deletionRecords[1]!.purgeAfter = new Date(NOW.getTime() + 500);
    database.notes[0]!.purgeAfter = new Date(NOW.getTime() + 500);
    await expectAuthError(
      restoreDeletedItem(database.client, actor(), deletions[0]!.deletionRecordId, new Date(NOW.getTime() + 1_000)),
      "RECOVERY_WINDOW_EXPIRED",
    );
    assert.notEqual(database.tasks[0]!.deletedAt, null);
    assert.notEqual(database.notes[0]!.deletedAt, null);
  });
});

test("concurrent delete/delete, restore/restore, and delete/restore permit one logical winner", async () => {
  const database = new FakeDeletionDatabase();
  const deletes = await Promise.allSettled([
    softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW),
    softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW),
  ]);
  assert.equal(deletes.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(deletes.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(database.deletionRecords.length, 1);
  const id = database.deletionRecords[0]!.id;
  const restores = await Promise.allSettled([
    restoreDeletedItem(database.client, actor(), id, new Date(NOW.getTime() + 1_000)),
    restoreDeletedItem(database.client, actor(), id, new Date(NOW.getTime() + 1_000)),
  ]);
  assert.equal(restores.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(restores.filter(({ status }) => status === "rejected").length, 1);

  const secondDeletion = await softDeleteEntity(
    database.client,
    actor(),
    { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
    new Date(NOW.getTime() + 2_000),
  );
  const deleteRestoreRace = await Promise.allSettled([
    softDeleteEntity(
      database.client,
      actor(),
      { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID },
      new Date(NOW.getTime() + 3_000),
    ),
    restoreDeletedItem(
      database.client,
      actor(),
      secondDeletion.deletionRecordId,
      new Date(NOW.getTime() + 3_000),
    ),
  ]);
  assert.equal(
    deleteRestoreRace.filter(({ status }) => status === "fulfilled").length,
    1,
  );
  assert.equal(
    deleteRestoreRace.filter(({ status }) => status === "rejected").length,
    1,
  );
  assert.equal(database.tasks[0]!.deletedAt, null);
});

test("restore rejects a conflicting deleted parent without modifying the child", async () => {
  const database = new FakeDeletionDatabase();
  const deletion = await softDeleteEntity(
    database.client,
    actor(),
    { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID },
    NOW,
  );
  database.discovery.deletedAt = new Date(NOW.getTime() + 500);
  database.discovery.deletedById = ACTOR_ID;
  database.discovery.purgeAfter = recoveryDeadline(database.discovery.deletedAt);

  await expectAuthError(
    restoreDeletedItem(
      database.client,
      actor(),
      deletion.deletionRecordId,
      new Date(NOW.getTime() + 1_000),
    ),
    "RESTORE_CONFLICT",
  );
  assert.notEqual(database.notes[0]!.deletedAt, null);
  assert.equal(database.deletionRecords[0]!.restoredAt, null);
  assert.equal(database.audits.length, 1);
});

test("Deleted Items listing is permission-scoped, paginated, filtered, and returns safe recovery summaries", async () => {
  const database = new FakeDeletionDatabase();
  await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryNote", entityId: NOTE_ID, discoveryId: DISCOVERY_ID }, NOW);
  const result = await listDeletedItems(database.client, actor(), {
    page: 1,
    pageSize: 20,
    entityType: "DiscoveryNote",
    recoveryState: "recoverable",
  }, new Date(NOW.getTime() + 1_000));
  assert.equal(result.deletedItems.length, 1);
  assert.equal(result.deletedItems[0]!.recoverable, true);
  assert.equal(result.deletedItems[0]!.restoreAvailable, true);
  assert.deepEqual(result.deletedItems[0]!.deletedBy, {
    id: ACTOR_ID,
    name: "Recovery Admin",
    email: "recovery@example.com",
  });
  assert.deepEqual(result.pagination, { page: 1, pageSize: 20, total: 1, totalPages: 1 });
});

test("purge foundation reports only expired active deletions and performs no delete", async () => {
  const database = new FakeDeletionDatabase();
  await softDeleteEntity(database.client, actor(), { entityType: "DiscoveryTask", entityId: TASK_ID, discoveryId: DISCOVERY_ID }, NOW);
  const dryRun = await getPurgeDryRun(database.client, recoveryDeadline(NOW));
  assert.deepEqual(dryRun.entityTypes, { DiscoveryTask: 1 });
  assert.equal(dryRun.eligibleCount, 1);
  assert.equal(dryRun.dryRun, true);
  assert.equal(database.tasks.length, 1);
  assert.notEqual(database.tasks[0]!.deletedAt, null);
});

test("delete and restore routes are POST actions with origin protection and no hard-delete handlers", async () => {
  for (const route of [discoveryDeleteRoute, taskDeleteRoute, noteDeleteRoute, restoreRoute]) {
    assert.equal(typeof route.POST, "function");
    assert.equal("DELETE" in route, false);
  }
  assert.equal(typeof deletedItemsRoute.GET, "function");
  assert.equal("POST" in deletedItemsRoute, false);
  const response = await discoveryDeleteRoute.POST(
    new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/delete`, {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    }),
    { params: Promise.resolve({ id: DISCOVERY_ID }) },
  );
  assert.equal(response.status, 403);
});

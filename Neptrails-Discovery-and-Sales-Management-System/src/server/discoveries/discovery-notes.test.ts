import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import * as noteDetailRoute from "@/app/api/discoveries/[id]/notes/[noteId]/route";
import * as notesRoute from "@/app/api/discoveries/[id]/notes/route";
import {
  createDiscoveryNoteRequestSchema,
  updateDiscoveryNoteRequestSchema,
} from "@/app/api/discoveries/note-request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscoveryNote,
  listDiscoveryNotes,
  updateDiscoveryNote,
} from "./discovery-notes";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000410";
const OTHER_DISCOVERY_ID = "00000000-0000-4000-8000-000000000411";
const NOTE_ID = "00000000-0000-4000-8000-000000000412";
const ACTOR_ID = "00000000-0000-4000-8000-000000000413";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const PERMISSIONS = [
  "DISCOVERY_INTERNAL_NOTE_VIEW",
  "DISCOVERY_INTERNAL_NOTE_CREATE",
  "DISCOVERY_INTERNAL_NOTE_EDIT",
];

type NoteRow = {
  id: string;
  discoveryId: string;
  noteType: string | null;
  content: string;
  createdById: string | null;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

class FakeNoteDatabase {
  discoveryDeleted = false;
  actorPermissions = [...PERMISSIONS];
  notes: NoteRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  failAudit = false;
  lastListArguments: Record<string, unknown> | undefined;
  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.discoveryDeleted
            ? { id: DISCOVERY_ID }
            : null,
      },
      discoveryNote: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.notes
            .filter(
              (row) =>
                row.discoveryId === DISCOVERY_ID && row.deletedAt === null,
            )
            .sort(
              (left, right) =>
                right.updatedAt.getTime() - left.updatedAt.getTime() ||
                right.createdAt.getTime() - left.createdAt.getTime() ||
                right.id.localeCompare(left.id),
            )
            .map((row) => this.select(row));
        },
        findFirst: async ({
          where,
        }: {
          where: { id: string; discoveryId: string; deletedAt: null };
        }) => {
          const row = this.notes.find(
            (candidate) =>
              candidate.id === where.id &&
              candidate.discoveryId === where.discoveryId &&
              candidate.deletedAt === null,
          );
          return row ? this.select(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: NoteRow = {
            id: `00000000-0000-4000-8000-${String(this.notes.length + 1).padStart(12, "0")}`,
            discoveryId: data.discoveryId as string,
            noteType: (data.noteType as string | null) ?? null,
            content: data.content as string,
            createdById: data.createdById as string,
            updatedById: data.updatedById as string,
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
          };
          this.notes.push(row);
          return this.select(row);
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const row = this.notes.find(({ id }) => id === where.id)!;
          Object.assign(row, data, { updatedAt: new Date(NOW.getTime() + 1_000) });
          return this.select(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failAudit) throw new Error("Simulated Note audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(
        callback: (tx: typeof transaction) => Promise<T>,
      ) => {
        const snapshot = structuredClone({
          notes: this.notes,
          audits: this.audits,
        });
        try {
          return await callback(transaction);
        } catch (error) {
          this.notes = snapshot.notes;
          this.audits = snapshot.audits;
          throw error;
        }
      },
    } as unknown as PrismaClient;
  }

  addNote(overrides: Partial<NoteRow> = {}) {
    const row: NoteRow = {
      id: NOTE_ID,
      discoveryId: DISCOVERY_ID,
      noteType: "Sales context",
      content: "Sensitive internal context",
      createdById: ACTOR_ID,
      updatedById: ACTOR_ID,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      ...overrides,
    };
    this.notes.push(row);
    return row;
  }

  private select(row: NoteRow) {
    return structuredClone({
      id: row.id,
      noteType: row.noteType,
      content: row.content,
      createdBy: row.createdById
        ? { id: row.createdById, name: "Note Manager" }
        : null,
      updatedBy: row.updatedById
        ? { id: row.updatedById, name: "Note Manager" }
        : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private actorRecord() {
    return {
      id: ACTOR_ID,
      name: "Note Manager",
      email: "notes@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: "role-note-manager",
            name: "NOTE_MANAGER",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({
              permission: { key },
            })),
          },
        },
      ],
    };
  }
}

function actor(permissions = [...PERMISSIONS]): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Note Manager",
    email: "notes@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [],
    permissions,
  };
}

async function expectAuthError(
  promise: Promise<unknown>,
  code: AuthError["code"],
) {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

test("Internal Note operations enforce exact view, create, and edit permissions", async (context) => {
  const database = new FakeNoteDatabase();
  database.addNote();
  await context.test("view", () =>
    expectAuthError(
      listDiscoveryNotes(database.client, actor([]), DISCOVERY_ID),
      "NOT_AUTHORIZED",
    ),
  );
  await context.test("create", () =>
    expectAuthError(
      createDiscoveryNote(
        database.client,
        actor(["DISCOVERY_INTERNAL_NOTE_VIEW"]),
        DISCOVERY_ID,
        { content: "Internal" },
      ),
      "NOT_AUTHORIZED",
    ),
  );
  await context.test("edit", () =>
    expectAuthError(
      updateDiscoveryNote(
        database.client,
        actor(["DISCOVERY_INTERNAL_NOTE_VIEW"]),
        DISCOVERY_ID,
        NOTE_ID,
        { content: "Changed" },
      ),
      "NOT_AUTHORIZED",
    ),
  );
});

test("Internal Note list is active-Discovery scoped, excludes deleted Notes, and uses stable newest ordering", async () => {
  const database = new FakeNoteDatabase();
  database.addNote({ id: "old", updatedAt: new Date("2026-10-01T00:00:00Z") });
  database.addNote({ id: "new", updatedAt: new Date("2026-10-05T00:00:00Z") });
  database.addNote({ id: "deleted", deletedAt: NOW });

  const notes = await listDiscoveryNotes(database.client, actor(), DISCOVERY_ID);

  assert.deepEqual(notes.map(({ id }) => id), ["new", "old"]);
  assert.deepEqual(database.lastListArguments!.where, {
    discoveryId: DISCOVERY_ID,
    deletedAt: null,
  });
  assert.deepEqual(database.lastListArguments!.orderBy, [
    { updatedAt: "desc" },
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.deepEqual(notes[0]!.createdBy, { id: ACTOR_ID, name: "Note Manager" });
});

test("Internal Note creation trims input, derives both actors, and writes content-free Audit data", async () => {
  const database = new FakeNoteDatabase();
  const note = await createDiscoveryNote(
    database.client,
    actor(),
    DISCOVERY_ID,
    { noteType: "  Follow up  ", content: "  private prospect details  " },
  );

  assert.equal(note.noteType, "Follow up");
  assert.equal(note.content, "private prospect details");
  assert.equal(database.notes[0]!.createdById, ACTOR_ID);
  assert.equal(database.notes[0]!.updatedById, ACTOR_ID);
  assert.equal(database.audits[0]!.action, "DISCOVERY_NOTE_CREATED");
  assert.equal(JSON.stringify(database.audits).includes("private prospect details"), false);
});

test("Internal Note creation rejects empty and over-bound content", async () => {
  const database = new FakeNoteDatabase();
  await expectAuthError(
    createDiscoveryNote(database.client, actor(), DISCOVERY_ID, { content: "  " }),
    "VALIDATION_ERROR",
  );
  await expectAuthError(
    createDiscoveryNote(database.client, actor(), DISCOVERY_ID, {
      content: "x".repeat(50_001),
    }),
    "VALIDATION_ERROR",
  );
  assert.equal(database.notes.length, 0);
  assert.equal(database.audits.length, 0);
});

test("Internal Note editing validates ownership and deletion state, attributes updater, and audits without content", async () => {
  const database = new FakeNoteDatabase();
  database.addNote();
  const note = await updateDiscoveryNote(
    database.client,
    actor(),
    DISCOVERY_ID,
    NOTE_ID,
    { noteType: " Updated type ", content: "replacement private content" },
  );

  assert.equal(note.noteType, "Updated type");
  assert.equal(database.notes[0]!.updatedById, ACTOR_ID);
  assert.equal(database.audits[0]!.action, "DISCOVERY_NOTE_UPDATED");
  assert.equal(
    JSON.stringify(database.audits[0]).includes("replacement private content"),
    false,
  );

  database.addNote({ id: "wrong-discovery", discoveryId: OTHER_DISCOVERY_ID });
  database.addNote({ id: "deleted-note", deletedAt: NOW });
  await expectAuthError(
    updateDiscoveryNote(
      database.client,
      actor(),
      DISCOVERY_ID,
      "wrong-discovery",
      { content: "No" },
    ),
    "DISCOVERY_NOTE_NOT_FOUND",
  );
  await expectAuthError(
    updateDiscoveryNote(
      database.client,
      actor(),
      DISCOVERY_ID,
      "deleted-note",
      { content: "No" },
    ),
    "DISCOVERY_NOTE_NOT_FOUND",
  );
});

test("Internal Note request schemas reject client-controlled actor and deletion fields", () => {
  for (const field of [
    "discoveryId",
    "createdById",
    "updatedById",
    "createdAt",
    "deletedAt",
    "deletedById",
    "purgeAfter",
  ]) {
    assert.equal(
      createDiscoveryNoteRequestSchema.safeParse({ content: "Note", [field]: "value" }).success,
      false,
    );
    assert.equal(
      updateDiscoveryNoteRequestSchema.safeParse({ content: "Note", [field]: "value" }).success,
      false,
    );
  }
});

test("deleted Discoveries reject every Internal Note operation", async () => {
  const database = new FakeNoteDatabase();
  database.addNote();
  database.discoveryDeleted = true;
  await expectAuthError(
    listDiscoveryNotes(database.client, actor(), DISCOVERY_ID),
    "DISCOVERY_NOT_FOUND",
  );
  await expectAuthError(
    createDiscoveryNote(database.client, actor(), DISCOVERY_ID, { content: "Note" }),
    "DISCOVERY_NOT_FOUND",
  );
  await expectAuthError(
    updateDiscoveryNote(database.client, actor(), DISCOVERY_ID, NOTE_ID, { content: "Note" }),
    "DISCOVERY_NOT_FOUND",
  );
});

test("Internal Note and Audit writes roll back atomically", async () => {
  const database = new FakeNoteDatabase();
  database.failAudit = true;
  await assert.rejects(
    createDiscoveryNote(database.client, actor(), DISCOVERY_ID, { content: "Private" }),
    /Simulated Note audit failure/,
  );
  assert.equal(database.notes.length, 0);
  assert.equal(database.audits.length, 0);
});

test("Internal Note mutations enforce origin and expose no delete endpoint", async () => {
  assert.equal("DELETE" in notesRoute, false);
  assert.equal("DELETE" in noteDetailRoute, false);
  const post = await notesRoute.POST(
    new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/notes`, {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    }),
    { params: Promise.resolve({ id: DISCOVERY_ID }) },
  );
  const patch = await noteDetailRoute.PATCH(
    new Request(
      `http://localhost:3000/api/discoveries/${DISCOVERY_ID}/notes/${NOTE_ID}`,
      { method: "PATCH", headers: { origin: "https://attacker.example" } },
    ),
    { params: Promise.resolve({ id: DISCOVERY_ID, noteId: NOTE_ID }) },
  );
  assert.equal(post.status, 403);
  assert.equal(patch.status, 403);
});

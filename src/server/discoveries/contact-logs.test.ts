import assert from "node:assert/strict";
import test from "node:test";

import { DiscoveryStatus, type PrismaClient } from "@prisma/client";

import * as contactDetailRoute from "@/app/api/discoveries/[id]/contacts/[contactId]/route";
import * as contactsRoute from "@/app/api/discoveries/[id]/contacts/route";
import {
  createContactLogRequestSchema,
  updateContactLogRequestSchema,
} from "@/app/api/discoveries/engagement-request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createContactLog,
  listContactLogs,
  updateContactLog,
} from "./contact-logs";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000110";
const CONTACT_ID = "00000000-0000-4000-8000-000000000111";
const ACTOR_ID = "00000000-0000-4000-8000-000000000112";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const CONTACT_PERMISSIONS = [
  "CONTACT_VIEW",
  "CONTACT_CREATE",
  "CONTACT_EDIT",
  "DISCOVERY_STATUS_CHANGE",
];

type ContactRow = {
  id: string;
  discoveryId: string;
  contactedAt: Date;
  contactMode: string;
  contactNumber: string | null;
  contactNumberKey: string | null;
  attemptState: string | null;
  outcome: string | null;
  purpose: string | null;
  details: string | null;
  statusHistoryId: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type HistoryRow = {
  id: string;
  discoveryId: string;
  previousStatus: DiscoveryStatus | null;
  newStatus: DiscoveryStatus;
  reason: string | null;
  changedAt: Date;
  changedById: string | null;
};

class FakeContactDatabase {
  status: DiscoveryStatus = DiscoveryStatus.VERIFICATION_CONTACT;
  deleted = false;
  actorPermissions = [...CONTACT_PERMISSIONS];
  contacts: ContactRow[] = [];
  history: HistoryRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  failContactAudit = false;
  lastListArguments: Record<string, unknown> | undefined;
  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.deleted
            ? {
                id: DISCOVERY_ID,
                status: this.status,
                name: "Test Discovery",
                propertyName: null,
                finalpointFid: null,
              }
            : null,
        update: async ({ data }: { data: { status: DiscoveryStatus } }) => {
          this.status = data.status;
          return { id: DISCOVERY_ID };
        },
      },
      discoveryStatusHistory: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: HistoryRow = {
            id: `history-${this.history.length + 1}`,
            discoveryId: data.discoveryId as string,
            previousStatus: data.previousStatus as DiscoveryStatus,
            newStatus: data.newStatus as DiscoveryStatus,
            reason: (data.reason as string | null) ?? null,
            changedAt: NOW,
            changedById: data.changedById as string,
          };
          this.history.push(row);
          return { ...structuredClone(row), changedBy: { id: ACTOR_ID, name: "Contact Manager" } };
        },
      },
      contactLog: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.contacts
            .filter(({ discoveryId }) => discoveryId === DISCOVERY_ID)
            .sort((left, right) => right.contactedAt.getTime() - left.contactedAt.getTime())
            .map((row) => this.enrich(row));
        },
        findFirst: async ({ where }: { where: { id: string; discoveryId: string } }) => {
          const row = this.contacts.find(
            ({ id, discoveryId }) => id === where.id && discoveryId === where.discoveryId,
          );
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: ContactRow = {
            id: CONTACT_ID,
            discoveryId: data.discoveryId as string,
            contactedAt: data.contactedAt as Date,
            contactMode: data.contactMode as string,
            contactNumber: (data.contactNumber as string | null) ?? null,
            contactNumberKey: (data.contactNumberKey as string | null) ?? null,
            attemptState: (data.attemptState as string | null) ?? null,
            outcome: (data.outcome as string | null) ?? null,
            purpose: (data.purpose as string | null) ?? null,
            details: (data.details as string | null) ?? null,
            statusHistoryId: (data.statusHistoryId as string | null) ?? null,
            createdById: data.createdById as string,
            createdAt: NOW,
            updatedAt: NOW,
          };
          this.contacts.push(row);
          return this.enrich(row);
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = this.contacts.find(({ id }) => id === where.id)!;
          Object.assign(row, data, { updatedAt: NOW });
          return this.enrich(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failContactAudit && data.action === "CONTACT_LOG_CREATED") {
            throw new Error("Simulated Contact audit failure.");
          }
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
        const snapshot = structuredClone({
          status: this.status,
          contacts: this.contacts,
          history: this.history,
          audits: this.audits,
        });
        try {
          return await callback(transaction);
        } catch (error) {
          this.status = snapshot.status;
          this.contacts = snapshot.contacts;
          this.history = snapshot.history;
          this.audits = snapshot.audits;
          throw error;
        }
      },
    } as unknown as PrismaClient;
  }

  addContact(overrides: Partial<ContactRow> = {}) {
    const row: ContactRow = {
      id: CONTACT_ID,
      discoveryId: DISCOVERY_ID,
      contactedAt: NOW,
      contactMode: "Phone Call",
      contactNumber: null,
      contactNumberKey: null,
      attemptState: "Success",
      outcome: "Follow Up",
      purpose: "Introduction",
      details: "Private details",
      statusHistoryId: null,
      createdById: ACTOR_ID,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    };
    this.contacts.push(row);
    return row;
  }

  private enrich(row: ContactRow) {
    const linked = this.history.find(({ id }) => id === row.statusHistoryId);
    return structuredClone({
      ...row,
      createdBy: row.createdById ? { id: ACTOR_ID, name: "Contact Manager" } : null,
      statusHistory: linked
        ? {
            id: linked.id,
            previousStatus: linked.previousStatus,
            newStatus: linked.newStatus,
            reason: linked.reason,
            changedAt: linked.changedAt,
          }
        : null,
    });
  }

  private actorRecord() {
    return {
      id: ACTOR_ID,
      name: "Contact Manager",
      email: "contact@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: "role-contact",
            name: "CONTACT_MANAGER",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })),
          },
        },
      ],
    };
  }
}

function actor(permissions = [...CONTACT_PERMISSIONS]): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Contact Manager",
    email: "contact@example.com",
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

test("Contact operations enforce CONTACT_VIEW, CONTACT_CREATE, and CONTACT_EDIT", async (context) => {
  const database = new FakeContactDatabase();
  database.addContact();
  await context.test("view", () => expectAuthError(listContactLogs(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED"));
  await context.test("create", () => expectAuthError(createContactLog(database.client, actor(["CONTACT_VIEW"]), DISCOVERY_ID, { contactedAt: NOW.toISOString(), contactMode: "Phone" }), "NOT_AUTHORIZED"));
  await context.test("edit", () => expectAuthError(updateContactLog(database.client, actor(["CONTACT_VIEW"]), DISCOVERY_ID, CONTACT_ID, { outcome: "Interested" }), "NOT_AUTHORIZED"));
});

test("Contact listing is Discovery-scoped, newest-first, and safely projected", async () => {
  const database = new FakeContactDatabase();
  database.addContact({ id: "contact-old", contactedAt: new Date("2026-10-01T10:00:00Z") });
  database.addContact({ id: "contact-new", contactedAt: new Date("2026-10-05T10:00:00Z") });
  const contacts = await listContactLogs(database.client, actor(), DISCOVERY_ID);
  assert.deepEqual(contacts.map(({ id }) => id), ["contact-new", "contact-old"]);
  assert.deepEqual(database.lastListArguments!.where, { discoveryId: DISCOVERY_ID });
  assert.deepEqual(database.lastListArguments!.orderBy, [
    { contactedAt: "desc" },
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.deepEqual(contacts[0]!.createdBy, { id: ACTOR_ID, name: "Contact Manager" });
});

test("Contact creation preserves attempt/outcome separation and creates no fake history", async () => {
  const database = new FakeContactDatabase();
  const result = await createContactLog(database.client, actor(), DISCOVERY_ID, {
    contactedAt: NOW.toISOString(),
    contactMode: " Phone Call ",
    contactNumber: " +977 980-123-4567 ",
    attemptState: " No Answer ",
    outcome: " Call Back Later ",
    details: "private narrative",
  });
  assert.equal(result.contact.contactMode, "Phone Call");
  assert.equal(result.contact.contactNumber, "+977 980-123-4567");
  assert.equal(database.contacts[0]!.contactNumberKey, "9779801234567");
  assert.equal(result.contact.attemptState, "No Answer");
  assert.equal(result.contact.outcome, "Call Back Later");
  assert.equal(result.contact.statusHistoryId, null);
  assert.equal(result.statusTransition, null);
  assert.equal(database.history.length, 0);
  assert.equal(database.audits[0]!.action, "CONTACT_LOG_CREATED");
  assert.equal(JSON.stringify(database.audits[0]).includes("private narrative"), false);
  assert.equal(JSON.stringify(database.audits[0]).includes("980-123-4567"), false);
  assert.equal(database.audits[0]!.newValue && (database.audits[0]!.newValue as Record<string, unknown>).hasContactNumber, true);
});

test("Contact creation atomically links a valid centralized status transition", async () => {
  const database = new FakeContactDatabase();
  const result = await createContactLog(database.client, actor(), DISCOVERY_ID, {
    contactedAt: NOW.toISOString(),
    contactMode: "Phone Call",
    outcome: "Interested",
    statusTransition: { status: DiscoveryStatus.OWNERSHIP_CLAIM },
  });
  assert.equal(database.status, DiscoveryStatus.OWNERSHIP_CLAIM);
  assert.equal(database.history.length, 1);
  assert.equal(result.contact.statusHistoryId, database.history[0]!.id);
  assert.equal(result.statusTransition?.history?.id, database.history[0]!.id);
  assert.deepEqual(database.audits.map(({ action }) => action), [
    "DISCOVERY_STATUS_CHANGED",
    "CONTACT_LOG_CREATED",
  ]);
});

test("legacy Contact transitions roll back without partial writes", async (context) => {
  const invalid = new FakeContactDatabase();
  await context.test("invalid transition", async () => {
    await expectAuthError(createContactLog(invalid.client, actor(), DISCOVERY_ID, {
      contactedAt: NOW.toISOString(), contactMode: "Phone", statusTransition: { status: DiscoveryStatus.BOOKABLE },
    }), "STATUS_TRANSITION_NOT_ALLOWED");
    assert.deepEqual([invalid.status, invalid.contacts.length, invalid.history.length, invalid.audits.length], [DiscoveryStatus.VERIFICATION_CONTACT, 0, 0, 0]);
  });
  const reasonRequired = new FakeContactDatabase();
  await context.test("retired target", async () => {
    await expectAuthError(createContactLog(reasonRequired.client, actor(), DISCOVERY_ID, {
      contactedAt: NOW.toISOString(), contactMode: "Phone", statusTransition: { status: DiscoveryStatus.UNREACHABLE },
    }), "STATUS_TRANSITION_NOT_ALLOWED");
    assert.deepEqual([reasonRequired.status, reasonRequired.contacts.length, reasonRequired.history.length, reasonRequired.audits.length], [DiscoveryStatus.VERIFICATION_CONTACT, 0, 0, 0]);
  });
});

test("Contact, status, history, and both audits roll back as one unit", async () => {
  const database = new FakeContactDatabase();
  database.failContactAudit = true;
  await assert.rejects(createContactLog(database.client, actor(), DISCOVERY_ID, {
    contactedAt: NOW.toISOString(), contactMode: "Phone", statusTransition: { status: DiscoveryStatus.OWNERSHIP_CLAIM },
  }), /Simulated Contact audit failure/);
  assert.deepEqual([database.status, database.contacts.length, database.history.length, database.audits.length], [DiscoveryStatus.VERIFICATION_CONTACT, 0, 0, 0]);
});

test("same-status Contact creation succeeds without synthetic history", async () => {
  const database = new FakeContactDatabase();
  database.status = DiscoveryStatus.VERIFICATION_CONTACT;
  const result = await createContactLog(database.client, actor(), DISCOVERY_ID, {
    contactedAt: NOW.toISOString(), contactMode: "Phone", outcome: "Call next week", statusTransition: { status: DiscoveryStatus.VERIFICATION_CONTACT },
  });
  assert.equal(result.statusTransition?.changed, false);
  assert.equal(result.contact.statusHistoryId, null);
  assert.equal(database.history.length, 0);
  assert.deepEqual(database.audits.map(({ action }) => action), ["CONTACT_LOG_CREATED"]);
});

test("Contact edit changes allowed fields while preserving creator, parent, and status history", async () => {
  const database = new FakeContactDatabase();
  database.history.push({ id: "history-1", discoveryId: DISCOVERY_ID, previousStatus: DiscoveryStatus.VERIFICATION_CONTACT, newStatus: DiscoveryStatus.OWNERSHIP_CLAIM, reason: null, changedAt: NOW, changedById: ACTOR_ID });
  database.addContact({ statusHistoryId: "history-1" });
  const updated = await updateContactLog(database.client, actor(), DISCOVERY_ID, CONTACT_ID, { contactedAt: "2026-10-06T11:00:00.000Z", attemptState: "Success", outcome: "Interested", details: "corrected details" });
  assert.equal(updated.statusHistoryId, "history-1");
  assert.equal(updated.discoveryId, DISCOVERY_ID);
  assert.equal(database.contacts[0]!.createdById, ACTOR_ID);
  assert.equal(database.audits[0]!.action, "CONTACT_LOG_UPDATED");
  assert.equal(JSON.stringify(database.audits[0]).includes("corrected details"), false);
});

test("Contact request schemas reject protected history/security fields", () => {
  for (const field of ["discoveryId", "createdById", "createdAt", "statusHistoryId", "contactNumberKey"] as const) {
    assert.equal(createContactLogRequestSchema.safeParse({ contactedAt: NOW.toISOString(), contactMode: "Phone", [field]: "value" }).success, false);
    assert.equal(updateContactLogRequestSchema.safeParse({ outcome: "Interested", [field]: "value" }).success, false);
  }
  assert.equal(updateContactLogRequestSchema.safeParse({ status: "INTERESTED" }).success, false);
});

test("Contact numbers require at least three digits and editing clears the comparison key", async () => {
  const database = new FakeContactDatabase();
  database.addContact({ contactNumber: "+977 9801234567", contactNumberKey: "9779801234567" });
  await assert.rejects(
    updateContactLog(database.client, actor(), DISCOVERY_ID, CONTACT_ID, { contactNumber: "x1" }),
    /at least 3 digits/,
  );
  const updated = await updateContactLog(database.client, actor(), DISCOVERY_ID, CONTACT_ID, { contactNumber: null });
  assert.equal(updated.contactNumber, null);
  assert.equal(database.contacts[0]!.contactNumberKey, null);
});

test("deleted Discoveries reject Contact list/create/edit", async () => {
  const database = new FakeContactDatabase(); database.addContact(); database.deleted = true;
  await expectAuthError(listContactLogs(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(createContactLog(database.client, actor(), DISCOVERY_ID, { contactedAt: NOW.toISOString(), contactMode: "Phone" }), "DISCOVERY_NOT_FOUND");
  await expectAuthError(updateContactLog(database.client, actor(), DISCOVERY_ID, CONTACT_ID, { outcome: "Interested" }), "DISCOVERY_NOT_FOUND");
});

test("Contact mutation routes enforce origin and expose no delete handler", async () => {
  assert.equal("DELETE" in contactsRoute, false);
  assert.equal("DELETE" in contactDetailRoute, false);
  const response = await contactsRoute.POST(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/contacts`, { method: "POST", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  const patch = await contactDetailRoute.PATCH(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/contacts/${CONTACT_ID}`, { method: "PATCH", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID, contactId: CONTACT_ID }) });
  assert.equal(response.status, 403);
  assert.equal(patch.status, 403);
});

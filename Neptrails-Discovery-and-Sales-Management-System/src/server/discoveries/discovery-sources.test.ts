import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import * as sourceDetailRoute from "@/app/api/discoveries/[id]/sources/[sourceId]/route";
import * as sourcesRoute from "@/app/api/discoveries/[id]/sources/route";
import {
  createDiscoverySourceRequestSchema,
  updateDiscoverySourceRequestSchema,
} from "@/app/api/discoveries/workflow-request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscoverySource,
  listDiscoverySources,
  updateDiscoverySource,
} from "./discovery-sources";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000010";
const OTHER_DISCOVERY_ID = "00000000-0000-4000-8000-000000000011";
const SOURCE_ID = "00000000-0000-4000-8000-000000000012";
const ACTOR_ID = "00000000-0000-4000-8000-000000000013";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const SOURCE_PERMISSIONS = ["SOURCE_VIEW", "SOURCE_CREATE", "SOURCE_EDIT"];

type SourceRow = {
  id: string;
  discoveryId: string;
  sourceType: string;
  sourceUrl: string | null;
  externalReference: string | null;
  collectedAt: Date | null;
  notes: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

class FakeSourceDatabase {
  discoveryDeleted = false;
  actorPermissions = [...SOURCE_PERMISSIONS];
  sources: SourceRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  lastListArguments: Record<string, unknown> | undefined;
  failAudit = false;
  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.discoveryDeleted ? { id: DISCOVERY_ID } : null,
      },
      discoverySource: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.sources.filter(({ discoveryId }) => discoveryId === DISCOVERY_ID).map((source) => this.enrich(source));
        },
        findFirst: async ({ where }: { where: { id: string; discoveryId: string } }) => {
          const source = this.sources.find(({ id, discoveryId }) => id === where.id && discoveryId === where.discoveryId);
          return source ? this.enrich(source) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const source: SourceRow = {
            id: `00000000-0000-4000-8000-${String(this.sources.length + 20).padStart(12, "0")}`,
            discoveryId: data.discoveryId as string,
            sourceType: data.sourceType as string,
            sourceUrl: (data.sourceUrl as string | null) ?? null,
            externalReference: (data.externalReference as string | null) ?? null,
            collectedAt: (data.collectedAt as Date | null) ?? null,
            notes: (data.notes as string | null) ?? null,
            createdById: data.createdById as string,
            createdAt: NOW,
            updatedAt: NOW,
          };
          this.sources.push(source);
          return this.enrich(source);
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const source = this.sources.find(({ id }) => id === where.id)!;
          Object.assign(source, data, { updatedAt: NOW });
          return this.enrich(source);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failAudit) throw new Error("Simulated audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
        const snapshot = structuredClone({ sources: this.sources, audits: this.audits });
        try { return await callback(transaction); }
        catch (error) { this.sources = snapshot.sources; this.audits = snapshot.audits; throw error; }
      },
    } as unknown as PrismaClient;
  }

  addSource(overrides: Partial<SourceRow> = {}) {
    const source: SourceRow = { id: SOURCE_ID, discoveryId: DISCOVERY_ID, sourceType: "Google Maps", sourceUrl: "https://maps.google.com/", externalReference: "place-1", collectedAt: NOW, notes: "Private research notes", createdById: ACTOR_ID, createdAt: NOW, updatedAt: NOW, ...overrides };
    this.sources.push(source);
    return source;
  }

  private enrich(source: SourceRow) {
    return structuredClone({ ...source, createdBy: source.createdById ? { id: ACTOR_ID, name: "Source Manager" } : null });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Source Manager", email: "source@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-source", name: "SOURCE_MANAGER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }
}

function actor(permissions = [...SOURCE_PERMISSIONS]): AuthUser {
  return { id: ACTOR_ID, name: "Source Manager", email: "source@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("Discovery Source operations enforce their exact permissions", async (context) => {
  const database = new FakeSourceDatabase(); database.addSource();
  await context.test("list", () => expectAuthError(listDiscoverySources(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED"));
  await context.test("create", () => expectAuthError(createDiscoverySource(database.client, actor(["SOURCE_VIEW"]), DISCOVERY_ID, { sourceType: "Referral" }), "NOT_AUTHORIZED"));
  await context.test("edit", () => expectAuthError(updateDiscoverySource(database.client, actor(["SOURCE_VIEW"]), DISCOVERY_ID, SOURCE_ID, { sourceType: "Referral" }), "NOT_AUTHORIZED"));
});

test("Source listing is Discovery-scoped with stable newest-first ordering", async () => {
  const database = new FakeSourceDatabase(); database.addSource();
  const sources = await listDiscoverySources(database.client, actor(), DISCOVERY_ID);
  assert.equal(sources.length, 1); assert.equal(sources[0]!.sourceType, "Google Maps");
  assert.deepEqual(database.lastListArguments!.where, { discoveryId: DISCOVERY_ID });
  assert.deepEqual(database.lastListArguments!.orderBy, [{ collectedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(sources[0]!.createdBy, { id: ACTOR_ID, name: "Source Manager" });
});

test("Source creation trims data, validates URL/date, derives creator, and audits without Notes", async () => {
  const database = new FakeSourceDatabase();
  const source = await createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: " Field Discovery ", sourceUrl: " https://example.com/source ", externalReference: " ref-10 ", collectedAt: "2026-10-05T10:15:00.000Z", notes: " detailed notes " });
  assert.equal(source.sourceType, "Field Discovery"); assert.equal(source.sourceUrl, "https://example.com/source");
  assert.equal(source.externalReference, "ref-10"); assert.equal(source.createdBy?.id, ACTOR_ID);
  assert.equal(database.audits[0]!.action, "DISCOVERY_SOURCE_CREATED");
  assert.equal((database.audits[0]!.metadata as { discoveryId: string }).discoveryId, DISCOVERY_ID);
  assert.equal(JSON.stringify(database.audits[0]).includes("detailed notes"), false);
});

test("Source edit verifies parent membership and records bounded audit values", async () => {
  const database = new FakeSourceDatabase(); database.addSource();
  const updated = await updateDiscoverySource(database.client, actor(), DISCOVERY_ID, SOURCE_ID, { sourceType: " Referral ", notes: "changed notes" });
  assert.equal(updated.sourceType, "Referral"); assert.equal(updated.notes, "changed notes");
  assert.equal(database.audits[0]!.action, "DISCOVERY_SOURCE_UPDATED");
  assert.deepEqual((database.audits[0]!.metadata as { changedFields: string[] }).changedFields, ["notes", "sourceType"]);
  assert.equal(JSON.stringify(database.audits[0]).includes("changed notes"), false);
  await expectAuthError(updateDiscoverySource(database.client, actor(), OTHER_DISCOVERY_ID, SOURCE_ID, { sourceType: "Other" }), "DISCOVERY_NOT_FOUND");
  database.sources[0]!.discoveryId = OTHER_DISCOVERY_ID;
  await expectAuthError(updateDiscoverySource(database.client, actor(), DISCOVERY_ID, SOURCE_ID, { sourceType: "Other" }), "DISCOVERY_SOURCE_NOT_FOUND");
});

test("deleted or missing Discoveries reject Source list and mutations", async () => {
  const database = new FakeSourceDatabase(); database.discoveryDeleted = true;
  await expectAuthError(listDiscoverySources(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: "Other" }), "DISCOVERY_NOT_FOUND");
});

test("Source validation rejects unsafe URLs and protected client fields", async () => {
  const database = new FakeSourceDatabase();
  await expectAuthError(createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: "Other", sourceUrl: "javascript:alert(1)" }), "VALIDATION_ERROR");
  await expectAuthError(createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: "Other", collectedAt: "October 5, 2026" }), "VALIDATION_ERROR");
  for (const protectedField of ["id", "discoveryId", "createdById", "createdAt"] as const) {
    assert.equal(createDiscoverySourceRequestSchema.safeParse({ sourceType: "Other", [protectedField]: "value" }).success, false);
    assert.equal(updateDiscoverySourceRequestSchema.safeParse({ [protectedField]: "value" }).success, false);
  }
});

test("Source mutations recheck current database permissions", async () => {
  const database = new FakeSourceDatabase(); database.actorPermissions = ["SOURCE_VIEW"];
  await expectAuthError(createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: "Referral" }), "NOT_AUTHORIZED");
  assert.equal(database.sources.length, 0); assert.equal(database.audits.length, 0);
});

test("Source and audit writes roll back atomically", async () => {
  const database = new FakeSourceDatabase(); database.failAudit = true;
  await assert.rejects(createDiscoverySource(database.client, actor(), DISCOVERY_ID, { sourceType: "Other" }), /Simulated audit failure/);
  assert.equal(database.sources.length, 0); assert.equal(database.audits.length, 0);
});

test("Source mutation routes enforce origin and expose no delete handler", async () => {
  assert.equal("DELETE" in sourcesRoute, false); assert.equal("DELETE" in sourceDetailRoute, false);
  const createResponse = await sourcesRoute.POST(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/sources`, { method: "POST", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  const updateResponse = await sourceDetailRoute.PATCH(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/sources/${SOURCE_ID}`, { method: "PATCH", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID, sourceId: SOURCE_ID }) });
  assert.equal(createResponse.status, 403); assert.equal(updateResponse.status, 403);
});

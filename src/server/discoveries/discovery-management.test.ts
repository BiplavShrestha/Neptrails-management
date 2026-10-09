import assert from "node:assert/strict";
import test from "node:test";

import { DiscoveryStatus, Prisma, type PrismaClient } from "@prisma/client";

import { PATCH as patchDiscoveryRoute } from "@/app/api/discoveries/[id]/route";
import { POST as createDiscoveryRoute } from "@/app/api/discoveries/route";
import {
  createDiscoveryRequestSchema,
  discoveryListQuerySchema,
  updateDiscoveryRequestSchema,
} from "@/app/api/discoveries/request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscovery,
  getDiscovery,
  listDiscoveries,
  updateDiscovery,
  validateImageJson,
} from "./discovery-management";

const NOW = new Date("2026-10-06T08:00:00.000Z");
const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
const TYPE_ID = "00000000-0000-4000-8000-000000000002";
const AREA_ID = "00000000-0000-4000-8000-000000000003";
const DISCOVERY_ID = "00000000-0000-4000-8000-000000000004";
const PERMISSIONS = ["DISCOVERY_VIEW", "DISCOVERY_CREATE", "DISCOVERY_EDIT"];

type Relation = { id: string; name: string; slug: string; isActive: boolean };
type RecordRow = {
  id: string;
  finalpointFid: string | null;
  name: string | null;
  propertyName: string | null;
  typeId: string | null;
  phone: string | null;
  address: string | null;
  details: string | null;
  areaId: string | null;
  photos: unknown;
  discoveryListingImages: unknown;
  informationImages: unknown;
  status: DiscoveryStatus;
  ownerName: string | null;
  ownerPhone: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  createdById: string | null;
  updatedById: string | null;
};

class FakeDiscoveryDatabase {
  types: Relation[] = [{ id: TYPE_ID, name: "Hotel", slug: "hotel", isActive: true }];
  areas: Relation[] = [{ id: AREA_ID, name: "Kathmandu", slug: "kathmandu", isActive: true }];
  discoveries: RecordRow[] = [];
  locations = new Map<string, { latitude: number; longitude: number } | null>();
  audits: Array<Record<string, unknown>> = [];
  actorPermissions = [...PERMISSIONS];
  lastFindMany: Record<string, unknown> | undefined;
  failAudit = false;
  sequence = 4;
  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      user: { findUnique: async ({ where }: { where: { id: string } }) => where.id === ACTOR_ID ? this.actorRecord() : null },
      discoveryType: {
        findUnique: async ({ where }: { where: { id: string } }) => this.types.find(({ id }) => id === where.id) ?? null,
        findMany: async () => structuredClone(this.types),
      },
      discoveryArea: {
        findUnique: async ({ where }: { where: { id: string } }) => this.areas.find(({ id }) => id === where.id) ?? null,
        findMany: async () => structuredClone(this.areas),
      },
      discovery: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastFindMany = structuredClone(arguments_);
          const where = arguments_.where as Record<string, unknown>;
          let rows = this.discoveries.filter((row) => row.deletedAt === null);
          if (where.typeId) rows = rows.filter((row) => row.typeId === where.typeId);
          if (where.areaId) rows = rows.filter((row) => row.areaId === where.areaId);
          if (where.status) rows = rows.filter((row) => row.status === where.status);
          const skip = arguments_.skip as number;
          const take = arguments_.take as number;
          return rows.slice(skip, skip + take).map((row) => this.enrich(row));
        },
        count: async ({ where }: { where: Record<string, unknown> }) => this.discoveries.filter((row) => row.deletedAt === null && (!where.typeId || row.typeId === where.typeId) && (!where.areaId || row.areaId === where.areaId) && (!where.status || row.status === where.status)).length,
        findFirst: async ({ where }: { where: { id: string; deletedAt: null } }) => {
          const row = this.discoveries.find((candidate) => candidate.id === where.id && candidate.deletedAt === null);
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          this.sequence += 1;
          const row: RecordRow = {
            id: `00000000-0000-4000-8000-${String(this.sequence).padStart(12, "0")}`,
            finalpointFid: (data.finalpointFid as string | null) ?? null,
            name: (data.name as string | null) ?? null,
            propertyName: (data.propertyName as string | null) ?? null,
            typeId: (data.typeId as string | null) ?? null,
            phone: (data.phone as string | null) ?? null,
            address: (data.address as string | null) ?? null,
            details: (data.details as string | null) ?? null,
            areaId: (data.areaId as string | null) ?? null,
            photos: normalizeJson(data.photos),
            discoveryListingImages: normalizeJson(data.discoveryListingImages),
            informationImages: normalizeJson(data.informationImages),
            status: DiscoveryStatus.DISCOVERED,
            ownerName: null,
            ownerPhone: null,
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
            createdById: data.createdById as string,
            updatedById: data.updatedById as string,
          };
          this.discoveries.push(row);
          this.locations.set(row.id, null);
          return { id: row.id };
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = this.discoveries.find(({ id }) => id === where.id);
          if (!row) throw new Error("Fake Discovery missing.");
          for (const [key, value] of Object.entries(data)) {
            if (key in row) (row as unknown as Record<string, unknown>)[key] = normalizeJson(value);
          }
          row.updatedAt = NOW;
          return { id: row.id };
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failAudit) throw new Error("Simulated audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
      $executeRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
        const id = values.at(-1) as string;
        if (query.join("").includes("= NULL")) this.locations.set(id, null);
        else this.locations.set(id, { longitude: values[0] as number, latitude: values[1] as number });
        return 1;
      },
      $queryRaw: async (query: Prisma.Sql) => query.values.filter((value): value is string => typeof value === "string").map((id) => {
        const location = this.locations.get(id) ?? null;
        return { id, latitude: location?.latitude ?? null, longitude: location?.longitude ?? null };
      }),
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
        const snapshot = this.snapshot();
        try { return await callback(transaction); }
        catch (error) { this.restore(snapshot); throw error; }
      },
    } as unknown as PrismaClient;
  }

  addDiscovery(overrides: Partial<RecordRow> = {}): RecordRow {
    const row: RecordRow = {
      id: DISCOVERY_ID,
      finalpointFid: "source-100",
      name: "Everest Stay",
      propertyName: "Everest Stay Pvt Ltd",
      typeId: TYPE_ID,
      phone: "+977-1-5550000",
      address: "Thamel, Kathmandu",
      details: "Source details",
      areaId: AREA_ID,
      photos: ["photo.jpg"],
      discoveryListingImages: [{ url: "listing.jpg" }],
      informationImages: null,
      status: DiscoveryStatus.DISCOVERED,
      ownerName: "Read Only Owner",
      ownerPhone: "+977-9800000000",
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      createdById: ACTOR_ID,
      updatedById: ACTOR_ID,
      ...overrides,
    };
    this.discoveries.push(row);
    this.locations.set(row.id, { latitude: 27.7172, longitude: 85.324 });
    return row;
  }

  private enrich(row: RecordRow) {
    return structuredClone({
      ...row,
      type: this.types.find(({ id }) => id === row.typeId) ?? null,
      area: this.areas.find(({ id }) => id === row.areaId) ?? null,
    });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Discovery Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-1", name: "DISCOVERY_MANAGER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }

  private snapshot() { return structuredClone({ discoveries: this.discoveries, locations: this.locations, audits: this.audits }); }
  private restore(snapshot: ReturnType<FakeDiscoveryDatabase["snapshot"]>) { this.discoveries = snapshot.discoveries; this.locations = snapshot.locations; this.audits = snapshot.audits; }
}

function normalizeJson(value: unknown): unknown {
  return value === Prisma.DbNull || value === undefined ? null : structuredClone(value);
}

function actor(permissions = [...PERMISSIONS]): AuthUser {
  return { id: ACTOR_ID, name: "Discovery Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [{ id: "role-1", name: "DISCOVERY_MANAGER" }], permissions };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("Discovery list requires view permission and excludes deleted records", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery();
  database.addDiscovery({ id: "00000000-0000-4000-8000-000000000099", deletedAt: NOW });
  await expectAuthError(listDiscoveries(database.client, actor([])), "NOT_AUTHORIZED");
  const result = await listDiscoveries(database.client, actor(), { page: 1, pageSize: 1 });
  assert.equal(result.discoveries.length, 1);
  assert.equal(result.pagination.total, 1);
  assert.deepEqual((database.lastFindMany!.where as Record<string, unknown>).deletedAt, null);
});

test("Discovery list builds approved search fields, direct filters, stable sorting, and pagination", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery();
  await listDiscoveries(database.client, actor(), { search: "Everest", typeId: TYPE_ID, areaId: AREA_ID, status: DiscoveryStatus.DISCOVERED, sortBy: "propertyName", sortOrder: "asc", page: 2, pageSize: 5 });
  const args = database.lastFindMany!;
  const where = args.where as { OR: Array<Record<string, unknown>>; typeId: string; areaId: string; status: string };
  assert.deepEqual(where.OR.map((entry) => Object.keys(entry)[0]), ["propertyName", "name", "phone", "address", "finalpointFid"]);
  assert.equal(where.typeId, TYPE_ID); assert.equal(where.areaId, AREA_ID); assert.equal(where.status, "DISCOVERED");
  assert.deepEqual(args.orderBy, [{ propertyName: "asc" }, { id: "asc" }]);
  assert.equal(args.skip, 5); assert.equal(args.take, 5);
});

test("Discovery create uses the schema status default, permits duplicate FIDs, derives actor fields, and audits safely", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery({ finalpointFid: "duplicate-fid" });
  const created = await createDiscovery(database.client, actor(), { finalpointFid: " duplicate-fid ", propertyName: " New Lodge ", typeId: TYPE_ID, areaId: AREA_ID, location: { latitude: 28, longitude: 84 }, photos: ["one.jpg", { url: "two.jpg" }] });
  const stored = database.discoveries.find(({ id }) => id === created.id)!;
  assert.equal(stored.finalpointFid, "duplicate-fid");
  assert.equal(stored.status, DiscoveryStatus.DISCOVERED);
  assert.equal(stored.createdById, ACTOR_ID); assert.equal(stored.updatedById, ACTOR_ID);
  assert.deepEqual(created.location, { latitude: 28, longitude: 84 });
  assert.equal(database.audits[0]!.action, "DISCOVERY_CREATED");
  assert.equal(JSON.stringify(database.audits[0]).includes("one.jpg"), false);
});

test("new Type and Area assignments must exist and be active", async (context) => {
  for (const testCase of [
    { name: "missing type", change: (db: FakeDiscoveryDatabase) => { db.types = []; }, input: { typeId: TYPE_ID }, code: "DISCOVERY_TYPE_NOT_FOUND" },
    { name: "inactive type", change: (db: FakeDiscoveryDatabase) => { db.types[0]!.isActive = false; }, input: { typeId: TYPE_ID }, code: "DISCOVERY_TYPE_INACTIVE" },
    { name: "missing area", change: (db: FakeDiscoveryDatabase) => { db.areas = []; }, input: { areaId: AREA_ID }, code: "DISCOVERY_AREA_NOT_FOUND" },
    { name: "inactive area", change: (db: FakeDiscoveryDatabase) => { db.areas[0]!.isActive = false; }, input: { areaId: AREA_ID }, code: "DISCOVERY_AREA_INACTIVE" },
  ] as const) {
    await context.test(testCase.name, async () => {
      const database = new FakeDiscoveryDatabase(); testCase.change(database);
      await expectAuthError(createDiscovery(database.client, actor(), testCase.input), testCase.code);
      assert.equal(database.discoveries.length, 0); assert.equal(database.audits.length, 0);
    });
  }
});

test("unrelated edits preserve inactive Type and Area references", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  database.types[0]!.isActive = false; database.areas[0]!.isActive = false;
  const updated = await updateDiscovery(database.client, actor(), DISCOVERY_ID, { phone: " 12345 " });
  assert.equal(updated.phone, "12345"); assert.equal(updated.typeId, TYPE_ID); assert.equal(updated.areaId, AREA_ID);
});

test("explicit changed assignments are revalidated", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery({ typeId: null, areaId: null });
  database.types[0]!.isActive = false;
  await expectAuthError(updateDiscovery(database.client, actor(), DISCOVERY_ID, { typeId: TYPE_ID }), "DISCOVERY_TYPE_INACTIVE");
  database.types[0]!.isActive = true; database.areas[0]!.isActive = false;
  await expectAuthError(updateDiscovery(database.client, actor(), DISCOVERY_ID, { areaId: AREA_ID }), "DISCOVERY_AREA_INACTIVE");
});

test("Discovery update edits core fields, updates and clears GIS, and records bounded audit metadata", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  let updated = await updateDiscovery(database.client, actor(), DISCOVERY_ID, { name: "Updated Name", location: { latitude: 29, longitude: 83 }, informationImages: ["info.jpg"] });
  assert.equal(updated.name, "Updated Name"); assert.deepEqual(updated.location, { latitude: 29, longitude: 83 });
  updated = await updateDiscovery(database.client, actor(), DISCOVERY_ID, { location: null });
  assert.equal(updated.location, null);
  const audit = database.audits[0]!;
  assert.equal(audit.action, "DISCOVERY_UPDATED");
  assert.deepEqual((audit.metadata as { changedFields: string[] }).changedFields, ["informationImages", "location", "name"]);
  assert.equal(JSON.stringify(audit).includes("info.jpg"), false);
});

test("details return relations, location, image JSON, status, and read-only owner values", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const detail = await getDiscovery(database.client, actor(), DISCOVERY_ID);
  assert.equal(detail.type?.name, "Hotel"); assert.equal(detail.area?.name, "Kathmandu");
  assert.deepEqual(detail.location, { latitude: 27.7172, longitude: 85.324 });
  assert.deepEqual(detail.photos, ["photo.jpg"]); assert.equal(detail.status, "DISCOVERED");
  assert.equal(detail.ownerName, "Read Only Owner"); assert.equal(detail.ownerPhone, "+977-9800000000");
});

test("missing and soft-deleted Discovery details return a safe not-found error", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery({ deletedAt: NOW });
  await expectAuthError(getDiscovery(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(updateDiscovery(database.client, actor(), "00000000-0000-4000-8000-000000000099", { name: "x" }), "DISCOVERY_NOT_FOUND");
});

test("create and update permissions are enforced before writes", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  await expectAuthError(createDiscovery(database.client, actor(["DISCOVERY_VIEW"]), {}), "NOT_AUTHORIZED");
  await expectAuthError(updateDiscovery(database.client, actor(["DISCOVERY_VIEW"]), DISCOVERY_ID, { name: "x" }), "NOT_AUTHORIZED");
  assert.equal(database.audits.length, 0);
});

test("transactions recheck current permission and roll back GIS/core data when audit fails", async () => {
  const unauthorized = new FakeDiscoveryDatabase(); unauthorized.actorPermissions = [];
  await expectAuthError(createDiscovery(unauthorized.client, actor(), { name: "Denied" }), "NOT_AUTHORIZED");
  assert.equal(unauthorized.discoveries.length, 0);
  const database = new FakeDiscoveryDatabase(); database.failAudit = true;
  await assert.rejects(createDiscovery(database.client, actor(), { name: "Rollback", location: { latitude: 27, longitude: 85 } }), /Simulated audit failure/);
  assert.equal(database.discoveries.length, 0); assert.equal(database.locations.size, 0); assert.equal(database.audits.length, 0);
});

test("image JSON accepts bounded arrays and rejects unapproved or excessive shapes", () => {
  assert.deepEqual(validateImageJson(["one", { url: "two" }, null]), ["one", { url: "two" }, null]);
  assert.equal(validateImageJson(null), null);
  assert.throws(() => validateImageJson({ url: "one" } as never), /JSON array or null/);
  assert.throws(() => validateImageJson(Array.from({ length: 101 }, () => "image")), /at most 100 items/);
});

test("API schemas reject status, owner, actor, deletion, and security metadata", () => {
  for (const forbidden of ["status", "ownerName", "ownerPhone", "createdById", "updatedById", "deletedAt", "deletedById", "purgeAfter"] as const) {
    assert.equal(createDiscoveryRequestSchema.safeParse({ [forbidden]: "value" }).success, false, forbidden);
    assert.equal(updateDiscoveryRequestSchema.safeParse({ [forbidden]: "value" }).success, false, forbidden);
  }
  assert.equal(updateDiscoveryRequestSchema.safeParse({}).success, false);
  assert.equal(discoveryListQuerySchema.safeParse({ sortBy: "passwordHash" }).success, false);
});

test("Discovery mutation routes reject cross-origin requests before authentication", async () => {
  const createResponse = await createDiscoveryRoute(new Request("http://localhost:3000/api/discoveries", { method: "POST", headers: { origin: "https://attacker.example" } }));
  const updateResponse = await patchDiscoveryRoute(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}`, { method: "PATCH", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  for (const response of [createResponse, updateResponse]) {
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: { code: "NOT_AUTHORIZED", message: "Request origin is not allowed." } });
  }
});

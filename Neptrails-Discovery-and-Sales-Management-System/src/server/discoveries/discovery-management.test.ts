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
import { emptyPhoneContacts, phoneContactsSchema } from "@/lib/discovery-phone-contacts";
import { DISCOVERY_FIELD_LABELS } from "@/lib/discovery-fields";
import { GET as getPhoneContactsRoute, PUT as putPhoneContactsRoute } from "@/app/api/discoveries/[id]/phone-contacts/route";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscovery,
  getDiscovery,
  getDiscoveryPhoneContacts,
  updateDiscoveryPhoneContacts,
  listDiscoveries,
  updateDiscovery,
  validateImageJson,
} from "./discovery-management";

const NOW = new Date("2026-10-06T08:00:00.000Z");
const ACTOR_ID = "00000000-0000-4000-8000-000000000001";
const TYPE_ID = "00000000-0000-4000-8000-000000000002";
const AREA_ID = "00000000-0000-4000-8000-000000000003";
const DISCOVERY_ID = "00000000-0000-4000-8000-000000000004";
const ROUTE_A = "00000000-0000-4000-8000-000000000010";
const ROUTE_B = "00000000-0000-4000-8000-000000000011";
const PERMISSIONS = ["DISCOVERY_VIEW", "DISCOVERY_CREATE", "DISCOVERY_EDIT"];

test("multiple trail routes are normalized, persisted, listed and audited without replacing Area or source data", async () => {
  const database = new FakeDiscoveryDatabase();
  const created = await createDiscovery(database.client, actor(), { propertyName: "Route property", areaId: AREA_ID, trailRouteIds: [ROUTE_A, ROUTE_A, ROUTE_B] });
  assert.deepEqual(created.trailRoutes, ["Route A", "Route B"]);
  assert.equal(created.areaId, AREA_ID);
  const updated = await updateDiscovery(database.client, actor(), created.id, { name: "Changed detail" });
  assert.deepEqual(updated.trailRoutes, created.trailRoutes);
  assert.deepEqual((await listDiscoveries(database.client, actor(), {})).discoveries[0].trailRoutes, created.trailRoutes);
  const cleared = await updateDiscovery(database.client, actor(), created.id, { trailRouteIds: [] });
  assert.deepEqual(cleared.trailRoutes, []);
  assert.equal(cleared.propertyName, created.propertyName);
  assert.equal(cleared.areaId, created.areaId);
  assert.equal(cleared.status, "DISCOVERED");
  assert.deepEqual((database.audits.at(-1)!.oldValue as { trailRoutes: string[] }).trailRoutes, created.trailRoutes);
  assert.deepEqual((database.audits.at(-1)!.newValue as { trailRoutes: string[] }).trailRoutes, []);
});

test("route writes validate at API and service boundaries and require edit permission", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery({ trailRoutes: ["Route A"] });
  for (const invalid of [null, "Route A", [""], ["x".repeat(121)], Array(21).fill("Route")]) {
    assert.equal(updateDiscoveryRequestSchema.safeParse({ trailRouteIds: invalid }).success, false);
    await assert.rejects(updateDiscovery(database.client, actor(), DISCOVERY_ID, { trailRouteIds: invalid as string[] }), /Select up to 20 existing Trail Routes/);
  }
  assert.equal(createDiscoveryRequestSchema.safeParse({ trailRouteIds: [ROUTE_A, ROUTE_B] }).success, true);
  await assert.rejects(updateDiscovery(database.client, { ...actor(), permissions: ["DISCOVERY_VIEW"] }, DISCOVERY_ID, { trailRouteIds: [] }), /Permission/);
  assert.deepEqual(database.discoveries[0].trailRoutes, ["Route A"]);
  assert.equal(database.audits.length, 0);
});

test("Discovery validation uses the same titles as the table without renaming stored fields", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const before = structuredClone(database.discoveries);
  for (const field of ["propertyName", "name", "ownerContactName"] as const) {
    await assert.rejects(updateDiscovery(database.client, actor(), DISCOVERY_ID, { [field]: "x".repeat(501) }), (error: unknown) => {
      assert.ok(error instanceof AuthError);
      assert.equal(error.message, `${DISCOVERY_FIELD_LABELS[field]} must be 500 characters or fewer.`);
      return true;
    });
  }
  assert.deepEqual(database.discoveries, before);
  assert.equal(database.audits.length, 0);
});

type Relation = { id: string; name: string; slug: string; isActive: boolean };
type RecordRow = {
  id: string;
  fid: number;
  onboardingLikelihood: number | null;
  finalpointFid: string | null;
  sourceDiscoveryId: string | null;
  name: string | null;
  propertyName: string | null;
  typeId: string | null;
  phone: string | null;
  phoneContacts: unknown;
  address: string | null;
  details: string | null;
  areaId: string | null;
  areaAssignmentStatus: "DETECTING" | "VERIFIED" | "NEEDS_VERIFICATION" | "UNASSIGNED";
  areaAssignmentSource: "OSM" | "MANUAL" | null;
  locationRevision: number;
  trailRoutes: string[];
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
  routes: Relation[] = [{ id: ROUTE_A, name: "Route A", slug: "route-a", isActive: true }, { id: ROUTE_B, name: "Route B", slug: "route-b", isActive: true }];
  links: { discoveryId: string; trailRouteId: string }[] = [];
  locations = new Map<string, { latitude: number; longitude: number } | null>();
  audits: Array<Record<string, unknown>> = [];
  areaHistory: Array<Record<string, unknown>> = [];
  detectionJobs: Array<Record<string, unknown>> = [];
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
      discoveryTrailRoute: { findMany: async (args?: { where?: { id: { in: string[] } } }) => structuredClone(this.routes.filter((route) => !args?.where || args.where.id.in.includes(route.id))) },
      discoveryTrailRouteAssignment: {
        deleteMany: async ({ where }: { where: { discoveryId: string; trailRouteId: { notIn: string[] } } }) => { this.links = this.links.filter((link) => link.discoveryId !== where.discoveryId || where.trailRouteId.notIn.includes(link.trailRouteId)); },
        createMany: async ({ data }: { data: Array<{ discoveryId: string; trailRouteId: string }> }) => { for (const link of data) if (!this.links.some((item) => item.discoveryId === link.discoveryId && item.trailRouteId === link.trailRouteId)) this.links.push(link); },
      },
      discoveryAreaAssignmentHistory: {
        create: async ({ data }: { data: Record<string, unknown> }) => { this.areaHistory.push(structuredClone(data)); return { id: `area-history-${this.areaHistory.length}` }; },
      },
      discoveryAreaSuggestion: { updateMany: async () => ({ count: 0 }) },
      discoveryAreaDetectionJob: {
        findFirst: async () => null,
        updateMany: async () => ({ count: 0 }),
        create: async ({ data }: { data: Record<string, unknown> }) => { this.detectionJobs.push(structuredClone(data)); return { id: `area-job-${this.detectionJobs.length}` }; },
      },
      discovery: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastFindMany = structuredClone(arguments_);
          const where = arguments_.where as Record<string, unknown>;
          let rows = this.discoveries.filter((row) => row.deletedAt === null);
          if (where.typeId) rows = rows.filter((row) => row.typeId === where.typeId);
          if (where.areaId) rows = rows.filter((row) => row.areaId === where.areaId);
          if (where.status) rows = rows.filter((row) => matchesStatus(row.status, where.status));
          for (const scope of (where.AND ?? []) as Array<Record<string, unknown>>) {
            rows = rows.filter((row) => matchesStatus(row.status, scope.status));
          }
          const skip = arguments_.skip as number;
          const take = arguments_.take as number;
          return rows.slice(skip, skip + take).map((row) => this.enrich(row));
        },
        count: async ({ where }: { where: Record<string, unknown> }) => this.discoveries.filter((row) => row.deletedAt === null && (!where.typeId || row.typeId === where.typeId) && (!where.areaId || row.areaId === where.areaId) && matchesStatus(row.status, where.status) && ((where.AND ?? []) as Array<Record<string, unknown>>).every((scope) => matchesStatus(row.status, scope.status))).length,
        findFirst: async ({ where }: { where: { id: string; deletedAt: null } }) => {
          const row = this.discoveries.find((candidate) => candidate.id === where.id && candidate.deletedAt === null);
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          this.sequence += 1;
          const row: RecordRow = {
            id: `00000000-0000-4000-8000-${String(this.sequence).padStart(12, "0")}`,
            fid: this.sequence,
            onboardingLikelihood: (data.onboardingLikelihood as number | null) ?? null,
            finalpointFid: (data.finalpointFid as string | null) ?? null,
            sourceDiscoveryId: null,
            name: (data.name as string | null) ?? null,
            propertyName: (data.propertyName as string | null) ?? null,
            typeId: (data.typeId as string | null) ?? null,
            phone: (data.phone as string | null) ?? null,
            phoneContacts: null,
            address: (data.address as string | null) ?? null,
            details: (data.details as string | null) ?? null,
            areaId: (data.areaId as string | null) ?? null,
            areaAssignmentStatus: (data.areaAssignmentStatus as RecordRow["areaAssignmentStatus"]) ?? "UNASSIGNED",
            areaAssignmentSource: (data.areaAssignmentSource as RecordRow["areaAssignmentSource"]) ?? null,
            locationRevision: (data.locationRevision as number | undefined) ?? 0,
            trailRoutes: (data.trailRoutes as string[] | undefined) ?? [],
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
            if (key in row) {
              const increment = value && typeof value === "object" && "increment" in value ? Number((value as { increment: unknown }).increment) : null;
              (row as unknown as Record<string, unknown>)[key] = increment === null ? normalizeJson(value) : Number((row as unknown as Record<string, unknown>)[key] ?? 0) + increment;
            }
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
      fid: 4,
      onboardingLikelihood: null,
      finalpointFid: "source-100",
      sourceDiscoveryId: "6bb50297-395e-4d55-b818-9890a67e2c69",
      name: "Everest Stay",
      propertyName: "Everest Stay Pvt Ltd",
      typeId: TYPE_ID,
      phone: "+977-1-5550000",
      phoneContacts: null,
      address: "Thamel, Kathmandu",
      details: "Source details",
      areaId: AREA_ID,
      areaAssignmentStatus: "VERIFIED",
      areaAssignmentSource: "MANUAL",
      locationRevision: 0,
      trailRoutes: [],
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
      trailRouteLinks: this.links.filter((link) => link.discoveryId === row.id).map((link) => ({ trailRoute: this.routes.find((route) => route.id === link.trailRouteId)! })),
      type: this.types.find(({ id }) => id === row.typeId) ?? null,
      area: this.areas.find(({ id }) => id === row.areaId) ?? null,
    });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Discovery Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-1", name: "DISCOVERY_MANAGER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }

  private snapshot() { return structuredClone({ links: this.links, discoveries: this.discoveries, locations: this.locations, audits: this.audits, areaHistory: this.areaHistory, detectionJobs: this.detectionJobs }); }
  private restore(snapshot: ReturnType<FakeDiscoveryDatabase["snapshot"]>) { this.links = snapshot.links; this.discoveries = snapshot.discoveries; this.locations = snapshot.locations; this.audits = snapshot.audits; this.areaHistory = snapshot.areaHistory; this.detectionJobs = snapshot.detectionJobs; }
}

function normalizeJson(value: unknown): unknown {
  return value === Prisma.DbNull || value === undefined ? null : structuredClone(value);
}

function actor(permissions = [...PERMISSIONS]): AuthUser {
  return { id: ACTOR_ID, name: "Discovery Manager", email: "manager@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [{ id: "role-1", name: "DISCOVERY_MANAGER" }], permissions };
}

function matchesStatus(status: DiscoveryStatus, filter: unknown): boolean {
  if (!filter) return true;
  if (typeof filter === "string") return status === filter;
  return (filter as { in: DiscoveryStatus[] }).in.includes(status);
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("Discovery list requires view permission and excludes deleted and legacy records", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery();
  database.addDiscovery({ id: "00000000-0000-4000-8000-000000000099", deletedAt: NOW });
  database.addDiscovery({ id: "00000000-0000-4000-8000-000000000098", status: DiscoveryStatus.FOLLOW_UP });
  database.addDiscovery({ id: "00000000-0000-4000-8000-000000000097", status: DiscoveryStatus.REMOVED });
  await expectAuthError(listDiscoveries(database.client, actor([])), "NOT_AUTHORIZED");
  const result = await listDiscoveries(database.client, actor(), { page: 1, pageSize: 1 });
  assert.equal(result.discoveries.length, 1);
  assert.equal(result.pagination.total, 1);
  assert.deepEqual((database.lastFindMany!.where as Record<string, unknown>).deletedAt, null);
  assert.equal((await listDiscoveries(database.client, actor(), { status: DiscoveryStatus.FOLLOW_UP })).pagination.total, 0);
});

test("Discovery list builds approved search fields, direct filters, stable sorting, and pagination", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery();
  await listDiscoveries(database.client, actor(), { search: "Everest", typeId: TYPE_ID, areaId: AREA_ID, status: DiscoveryStatus.DISCOVERED, sortBy: "propertyName", sortOrder: "asc", page: 2, pageSize: 5 });
  const args = database.lastFindMany!;
  const where = args.where as { OR: Array<Record<string, unknown>>; typeId: string; areaId: string; status: string };
  assert.deepEqual(where.OR.map((entry) => Object.keys(entry)[0]), ["propertyName", "name", "ownerContactName", "phone", "address", "finalpointFid", ...Array(8).fill("phoneContacts")]);
  assert.equal(where.typeId, TYPE_ID); assert.equal(where.areaId, AREA_ID); assert.equal(where.status, "DISCOVERED");
  assert.deepEqual(args.orderBy, [{ propertyName: "asc" }, { id: "asc" }]);
  assert.equal(args.skip, 5); assert.equal(args.take, 5);
});

test("Discovery create generates a unique FID even when source FIDs repeat, derives actor fields, and audits safely", async () => {
  const database = new FakeDiscoveryDatabase();
  database.addDiscovery({ finalpointFid: "duplicate-fid" });
  const created = await createDiscovery(database.client, actor(), { finalpointFid: " duplicate-fid ", propertyName: " New Lodge ", typeId: TYPE_ID, areaId: AREA_ID, location: { latitude: 28, longitude: 84 }, photos: ["one.jpg", { url: "two.jpg" }] });
  const stored = database.discoveries.find(({ id }) => id === created.id)!;
  assert.equal(stored.finalpointFid, "duplicate-fid");
  assert.equal(created.fid, 5);
  assert.notEqual(created.fid, database.discoveries[0]!.fid);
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
  assert.equal(detail.sourceDiscoveryId, "6bb50297-395e-4d55-b818-9890a67e2c69");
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

test("API schemas reject read-only source, status, owner, actor, deletion, and security metadata", () => {
  for (const forbidden of ["phoneContacts", "sourceDiscoveryId", "fid", "status", "ownerName", "ownerPhone", "createdById", "updatedById", "deletedAt", "deletedById", "purgeAfter"] as const) {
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

test("onboarding likelihood is manual, bounded, permission-protected, and audited", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  assert.equal((await getDiscovery(database.client, actor(), DISCOVERY_ID)).onboardingLikelihood, null);
  for (const value of [0, 6, 1.5, "5"]) {
    await expectAuthError(updateDiscovery(database.client, actor(), DISCOVERY_ID, { onboardingLikelihood: value as number }), "VALIDATION_ERROR");
  }
  await expectAuthError(updateDiscovery(database.client, actor(["DISCOVERY_VIEW"]), DISCOVERY_ID, { onboardingLikelihood: 5 }), "NOT_AUTHORIZED");
  const updated = await updateDiscovery(database.client, actor(), DISCOVERY_ID, { onboardingLikelihood: 5 });
  assert.equal(updated.onboardingLikelihood, 5);
  assert.equal(updated.status, DiscoveryStatus.DISCOVERED);
  assert.equal((database.audits[0]!.oldValue as Record<string, unknown>).onboardingLikelihood, null);
  assert.equal((database.audits[0]!.newValue as Record<string, unknown>).onboardingLikelihood, 5);
  assert.equal((await updateDiscovery(database.client, actor(), DISCOVERY_ID, { onboardingLikelihood: null })).onboardingLikelihood, null);
  await expectAuthError(updateDiscovery(database.client, actor(), DISCOVERY_ID, { fid: 999 } as never), "VALIDATION_ERROR");
});

test("phone directory initially uses the source phone without writing or inventing info", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const result = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  assert.equal(result.contacts.primary.number, "+977-1-5550000");
  assert.equal(result.contacts.primary.info, "");
  assert.equal(result.usingSourcePhone, true);
  assert.equal(database.discoveries[0]!.phoneContacts, null);
  assert.equal(database.audits.length, 0);
  const list = await listDiscoveries(database.client, actor());
  assert.equal(list.discoveries[0]!.phoneContactCount, 1);
  assert.equal(list.discoveries[0]!.primaryPhone, result.contacts.primary.number);
  assert.equal("phoneContacts" in list.discoveries[0]!, false);
});

test("Call info metadata includes actual current status without writing any data", async () => {
  const database = new FakeDiscoveryDatabase();
  const discovery = database.addDiscovery();
  discovery.status = DiscoveryStatus.INTERESTED;
  const before = structuredClone(database.discoveries);
  const result = await getDiscoveryPhoneContacts(database.client, actor(["DISCOVERY_VIEW"]), DISCOVERY_ID);
  assert.equal(result.discovery.status, DiscoveryStatus.INTERESTED);
  assert.deepEqual(database.discoveries, before);
  assert.equal(database.audits.length, 0);
});

test("four phone contacts save atomically, preserve source and workflow, and audit only safe summaries", async () => {
  const database = new FakeDiscoveryDatabase(); const before = structuredClone(database.addDiscovery());
  const loaded = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  const contacts = phoneContactsSchema.parse({
    primary: { number: " 10001 ", info: " Owner · WhatsApp " },
    secondary: { number: "10002", info: "Reception" },
    third: { number: "10003", info: "Manager" },
    fourth: { number: "10004", info: "After hours" },
  });
  const result = await updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts, expectedContacts: loaded.contacts });
  assert.equal(result.discovery.status, before.status);
  assert.equal(result.contacts.primary.number, "10001");
  assert.equal(result.contacts.primary.info, "Owner · WhatsApp");
  assert.equal(result.usingSourcePhone, false);
  const after = database.discoveries[0]!;
  assert.deepEqual({ ...after, phoneContacts: null }, before);
  const list = await listDiscoveries(database.client, actor());
  assert.equal(list.discoveries[0]!.primaryPhone, "10001");
  assert.equal(list.discoveries[0]!.phoneContactCount, 4);
  const audit = database.audits[0]!;
  assert.equal(audit.action, "DISCOVERY_PHONE_CONTACTS_UPDATED");
  assert.deepEqual(audit.oldValue, { filledSlots: 1 });
  assert.deepEqual(audit.newValue, { filledSlots: 4 });
  assert.deepEqual(audit.metadata, { source: "discovery-phone-contacts", changedSlots: ["primary", "secondary", "third", "fourth"] });
  assert.doesNotMatch(JSON.stringify(audit), /10001|WhatsApp|Reception/);
  await updateDiscovery(database.client, actor(), DISCOVERY_ID, { name: "Changed hotel name" });
  assert.deepEqual((await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID)).contacts, result.contacts);
});

test("clearing the directory does not restore the original source phone into Primary", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const loaded = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  await updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts: emptyPhoneContacts(), expectedContacts: loaded.contacts });
  const result = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  assert.deepEqual(result.contacts, emptyPhoneContacts());
  assert.equal(result.discovery.sourcePhone, "+977-1-5550000");
  const list = await listDiscoveries(database.client, actor());
  assert.equal(list.discoveries[0]!.primaryPhone, null);
  assert.equal(list.discoveries[0]!.phoneContactCount, 0);
});

test("phone contact mutations reject stale edits without overwriting a newer save", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const { contacts: expectedContacts } = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  const contacts = { ...expectedContacts, secondary: { ...expectedContacts.secondary, number: "10002", info: "Reception" } };
  await updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts, expectedContacts });
  await expectAuthError(updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts: emptyPhoneContacts(), expectedContacts }), "DISCOVERY_CONTACTS_CHANGED");
  assert.deepEqual((await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID)).contacts, contacts);
  assert.equal(database.audits.length, 1);
});

test("phone directory requires permissions, rechecks actor, and rejects deleted records", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery();
  const input = { contacts: emptyPhoneContacts(), expectedContacts: emptyPhoneContacts() };
  await expectAuthError(getDiscoveryPhoneContacts(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED");
  await expectAuthError(updateDiscoveryPhoneContacts(database.client, actor(["DISCOVERY_VIEW"]), DISCOVERY_ID, input), "NOT_AUTHORIZED");
  database.actorPermissions = ["DISCOVERY_VIEW"];
  await expectAuthError(updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, input), "NOT_AUTHORIZED");
  database.actorPermissions = [...PERMISSIONS]; database.discoveries[0]!.deletedAt = NOW;
  await expectAuthError(getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, input), "DISCOVERY_NOT_FOUND");
  assert.equal(database.audits.length, 0);
});

test("phone directory validation and audit failure leave the record unchanged", async () => {
  const database = new FakeDiscoveryDatabase(); const before = structuredClone(database.addDiscovery());
  const { contacts: expectedContacts } = await getDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID);
  const contacts = emptyPhoneContacts();
  await expectAuthError(updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts, expectedContacts, status: "CONTACTED" } as never), "VALIDATION_ERROR");
  database.failAudit = true;
  await assert.rejects(updateDiscoveryPhoneContacts(database.client, actor(), DISCOVERY_ID, { contacts, expectedContacts }), /Simulated audit failure/);
  assert.deepEqual(database.discoveries[0], before);
  assert.equal(database.audits.length, 0);
});

test("phone contact routes reject unauthenticated reads and invalid-origin writes", async () => {
  const url = `http://localhost:3000/api/discoveries/${DISCOVERY_ID}/phone-contacts`;
  const context = { params: Promise.resolve({ id: DISCOVERY_ID }) };
  const response = await getPhoneContactsRoute(new Request(url), context);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  for (const origin of ["https://attacker.example", "null", ""]) {
    const response = await putPhoneContactsRoute(new Request(url, { method: "PUT", headers: { origin } }), context);
    assert.equal(response.status, 403);
  }
});


test("route links preserve inactive history, reject invalid/new inactive routes and roll back with audit", async () => {
  const database = new FakeDiscoveryDatabase(); database.addDiscovery({ trailRoutes: ["Preserved source label"] });
  database.routes[0].isActive = false;
  await assert.rejects(updateDiscovery(database.client, actor(), DISCOVERY_ID, { trailRouteIds: [ROUTE_A] }), /active Trail Routes/);
  await assert.rejects(updateDiscovery(database.client, actor(), DISCOVERY_ID, { trailRouteIds: [ACTOR_ID] }), /not found/);
  database.links.push({ discoveryId: DISCOVERY_ID, trailRouteId: ROUTE_A });
  const kept = await updateDiscovery(database.client, actor(), DISCOVERY_ID, { trailRouteIds: [ROUTE_A, ROUTE_B] });
  assert.deepEqual(kept.trailRoutes, ["Route A", "Route B"]);
  assert.equal(kept.assignedTrailRoutes[0].isActive, false);
  database.failAudit = true;
  await assert.rejects(updateDiscovery(database.client, actor(), DISCOVERY_ID, { trailRouteIds: [] }), /audit failure/);
  assert.equal(database.links.length, 2);
  assert.deepEqual(database.discoveries[0].trailRoutes, ["Preserved source label"]);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ trailRoutes: ["New name"] }).success, false);
});

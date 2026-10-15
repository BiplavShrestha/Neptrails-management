import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { Prisma, PrismaClient } from "@prisma/client";
import { emptyPhoneContacts } from "../src/lib/discovery-phone-contacts";

// Opt-in PostgreSQL integration test; only the generated test schema is written.
const schema = `marketing_test_${randomUUID().replaceAll("-", "")}`;
const sourceUrl = new URL(process.env.DATABASE_URL!);
if (!["127.0.0.1", "localhost"].includes(sourceUrl.hostname) || sourceUrl.port !== "55432" || sourceUrl.pathname !== "/neptrails_discovery") throw new Error("Use only the standalone loopback development database.");
sourceUrl.searchParams.set("schema", schema);
process.env.DATABASE_URL = sourceUrl.toString();
process.env.DIRECT_URL = sourceUrl.toString();
const client = withTestPostgis(new PrismaClient({ datasourceUrl: sourceUrl.toString() }));
let appClient: PrismaClient | undefined;
let created = false;
let phase = "schema setup";
function withTestPostgis(connection: PrismaClient): PrismaClient {
  if (!/^marketing_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Invalid isolated schema.");
  const transact = connection.$transaction.bind(connection);
  // The disposable schema contains the tables; PostGIS types/functions live in public.
  // Limit the search-path adjustment to test transactions, not database/role settings.
  const prepare = (tx: Prisma.TransactionClient) => tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}", public`);
  return new Proxy(connection, { get(target, key) {
    if (key === "$queryRaw") return (...args: unknown[]) => transact(async (tx) => { await prepare(tx); return Reflect.apply(tx.$queryRaw, tx, args); });
    if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel; maxWait?: number; timeout?: number }) => transact(async (tx) => { await prepare(tx); return work(tx); }, options);
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } });
}
function sql(query: string) {
  if (!/^marketing_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Invalid isolated schema.");
  return new Promise<void>((resolve, reject) => {
    const child = execFile("docker", ["compose", "exec", "-T", "database", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q'], (error) => error ? reject(new Error("Isolated marketing test SQL failed.")) : resolve());
    child.stdin!.end(`DO $$ BEGIN IF current_database() <> 'neptrails_discovery' THEN RAISE EXCEPTION 'Wrong database'; END IF; END $$;\nSET search_path TO "${schema}", public;\n${query}`);
  });
}

async function main() {
  try {
    await sql(`CREATE SCHEMA "${schema}";`); created = true;
    for (const entry of (await readdir("prisma/migrations")).sort()) if (/^\d/.test(entry)) {
      phase = `migration ${entry}`;
      if (entry === "20261014200000_discovery_trail_routes") {
        // Exercise the additive migration against a pre-existing source record.
        const fixtureId = "00000000-0000-4000-8000-000000000099";
        await sql(`INSERT INTO "Discovery" (id, name, "propertyName", phone, details, "updatedAt") VALUES ('${fixtureId}', 'Original detail', 'Original property', 'original phone', 'Original notes', NOW());`);
        const before = await client.$queryRaw<Array<{ value: string }>>`SELECT to_jsonb(d)::text AS value FROM "Discovery" d WHERE id = ${fixtureId}::uuid`;
        await sql(await readFile(`prisma/migrations/${entry}/migration.sql`, "utf8"));
        const after = await client.$queryRaw<Array<{ value: string; trailRoutes: string[] }>>`SELECT (to_jsonb(d) - 'trailRoutes')::text AS value, "trailRoutes" FROM "Discovery" d WHERE id = ${fixtureId}::uuid`;
        assert.equal(after[0].value, before[0].value);
        assert.deepEqual(after[0].trailRoutes, []);
        await client.discovery.delete({ where: { id: fixtureId } }); // Generated test schema only.
      } else if (entry === "20261014210000_managed_trail_routes") {
        const fixtureId = "00000000-0000-4000-8000-000000000098";
        await sql(`INSERT INTO "Discovery" (id, "propertyName", "trailRoutes", "updatedAt", "deletedAt") VALUES ('${fixtureId}', 'Preserved fixture', ARRAY[' Route A ', 'route a', 'Route B'], NOW(), NOW());`);
        const before = await client.$queryRaw<Array<{ value: string }>>`SELECT to_jsonb(d)::text AS value FROM "Discovery" d WHERE id = ${fixtureId}::uuid`;
        await sql(await readFile(`prisma/migrations/${entry}/migration.sql`, "utf8"));
        const after = await client.$queryRaw<Array<{ value: string }>>`SELECT to_jsonb(d)::text AS value FROM "Discovery" d WHERE id = ${fixtureId}::uuid`;
        assert.deepEqual(after, before);
        assert.equal(await client.discoveryTrailRoute.count(), 2);
        assert.equal(await client.discoveryTrailRouteAssignment.count(), 2);
      } else if (entry === "20261014220000_trail_route_uuid_compatibility") {
        const before = await client.discoveryTrailRouteAssignment.findMany({ select: { discoveryId: true, trailRoute: { select: { name: true } } }, orderBy: { trailRoute: { name: "asc" } } });
        await sql(await readFile(`prisma/migrations/${entry}/migration.sql`, "utf8"));
        const { z } = await import("zod");
        const routes = await client.discoveryTrailRoute.findMany();
        assert.equal(routes.length, 2);
        for (const route of routes) assert.equal(z.string().uuid().safeParse(route.id).success, true);
        assert.deepEqual(await client.discoveryTrailRouteAssignment.findMany({ select: { discoveryId: true, trailRoute: { select: { name: true } } }, orderBy: { trailRoute: { name: "asc" } } }), before);
        const preserved = await client.discovery.findUniqueOrThrow({ where: { id: "00000000-0000-4000-8000-000000000098" } });
        assert.deepEqual(preserved.trailRoutes, [" Route A ", "route a", "Route B"]);
        await client.discoveryTrailRouteAssignment.deleteMany(); await client.discoveryTrailRoute.deleteMany();
        await client.discovery.delete({ where: { id: preserved.id } }); // Isolated migration fixture only.
      } else await sql(await readFile(`prisma/migrations/${entry}/migration.sql`, "utf8"));
    }
    phase = "fixture creation";
    const { getMarketingOverview } = await import("../src/server/marketing/marketing-overview");
    const { resolveAnalyticsDateRange } = await import("../src/server/analytics/date-range");
    const { getEffectiveUser } = await import("../src/server/auth/permissions");
    const { createSession } = await import("../src/server/auth/session");
    const { SESSION_COOKIE_NAME } = await import("../src/server/auth/config");
    const { GET } = await import("../src/app/api/marketing/overview/route");
    appClient = (await import("../src/lib/db/prisma")).prisma;
    const appTestClient = withTestPostgis(appClient);
    Object.defineProperty(appClient, "$transaction", { value: appTestClient.$transaction });
    const permissions = ["AREA_VIEW", "AREA_CREATE", "AREA_EDIT", "AREA_DISABLE", "ANALYTICS_VIEW", "DISCOVERY_VIEW", "DISCOVERY_CREATE", "DISCOVERY_EDIT", "CONTACT_VIEW", "TASK_VIEW", "SOURCE_VIEW"];
    const role = await client.role.create({ data: { name: "MARKETING_TEST", rolePermissions: { create: permissions.map((key) => ({ permission: { create: { key } } })) } } });
    const user = await client.user.create({ data: { name: "Marketing test", email: "marketing-test@example.invalid", passwordHash: "unused-fixture", mustChangePassword: false, userRoles: { create: { roleId: role.id } } } });
    const actor = (await getEffectiveUser(user.id, client))!;
    const now = new Date("2026-10-14T12:00:00Z");
    const range = resolveAnalyticsDateRange({ preset: "last30" }, now);
    const eventAt = new Date("2026-10-01T12:00:00Z");
    const type = await client.discoveryType.create({ data: { name: "Fixture type", slug: "fixture", isActive: false } });
    const area = await client.discoveryArea.create({ data: { name: "Fixture area", slug: "fixture", isActive: false } });
    const p1 = await client.discovery.create({ data: { propertyName: "Interested fixture", ownerContactName: "Test owner", status: "INTERESTED", phone: "9800000000", onboardingLikelihood: 4, typeId: type.id, areaId: area.id, updatedAt: new Date("2026-08-01T00:00:00Z") } });
    const p2 = await client.discovery.create({ data: { propertyName: "Cleared directory", status: "FOLLOW_UP", phone: "9800000001", phoneContacts: emptyPhoneContacts(), onboardingLikelihood: 5, updatedAt: now } });
    await client.discovery.create({ data: { status: "BOOKABLE", onboardingLikelihood: 5, updatedAt: now } });
    const legacy = emptyPhoneContacts(); legacy.third.number = "9800000002";
    await client.discovery.create({ data: { propertyName: "Preserved legacy", phoneContacts: legacy, onboardingLikelihood: 4, updatedAt: now } });
    const grouped = emptyPhoneContacts(); grouped.ownerPrimary.number = "9800000003";
    await client.discovery.create({ data: { propertyName: "Removal requested", status: "REMOVAL_REQUESTED", onboardingLikelihood: 5, phoneContacts: grouped, updatedAt: now } });
    await client.discovery.create({ data: { propertyName: "Whitespace phone", phone: "  ", updatedAt: now } });
    const deleted = await client.discovery.create({ data: { propertyName: "Deleted fixture", status: "INTERESTED", onboardingLikelihood: 5, deletedAt: now } });
    const routeRows = await Promise.all(["Route A", "Route B", "Route C", "Route D", "Route E", "Route F", "Deleted route"].map((name) => client.discoveryTrailRoute.create({ data: { name, nameKey: name.toLowerCase(), slug: name.toLowerCase().replaceAll(" ", "-") } })));
    const [routeA, routeB, routeC, routeD, routeE, routeF, deletedRoute] = routeRows;
    await client.discoveryTrailRouteAssignment.createMany({ data: [
      { discoveryId: p1.id, trailRouteId: routeA.id }, { discoveryId: p1.id, trailRouteId: routeB.id },
      { discoveryId: p2.id, trailRouteId: routeA.id }, { discoveryId: deleted.id, trailRouteId: deletedRoute.id }, { discoveryId: deleted.id, trailRouteId: routeA.id },
    ] });
    await client.contactLog.createMany({ data: [
      { discoveryId: p1.id, contactedAt: eventAt, contactMode: "Phone", outcome: "Interested" },
      { discoveryId: p1.id, contactedAt: range.from, contactMode: "Phone" },
      { discoveryId: p1.id, contactedAt: new Date(range.from.getTime() - 1000), contactMode: "Phone" },
      { discoveryId: p2.id, contactedAt: range.toExclusive, contactMode: "Phone" },
      { discoveryId: deleted.id, contactedAt: eventAt, contactMode: "Phone" },
    ] });
    await client.discoveryStatusHistory.createMany({ data: [
      { discoveryId: p1.id, newStatus: "INTERESTED", changedAt: eventAt },
      { discoveryId: p1.id, newStatus: "INTERESTED", changedAt: new Date(eventAt.getTime() + 1000) },
      { discoveryId: deleted.id, newStatus: "INTERESTED", changedAt: eventAt },
    ] });
    await client.discoveryTask.createMany({ data: [
      { discoveryId: p1.id, title: "Overdue", dueAt: eventAt },
      { discoveryId: p2.id, title: "Deleted task", dueAt: eventAt, deletedAt: now },
      { discoveryId: deleted.id, title: "Deleted parent task", dueAt: eventAt },
    ] });
    await client.discoverySource.createMany({ data: [{ discoveryId: p1.id, sourceType: "Field" }, { discoveryId: p1.id, sourceType: "Field" }, { discoveryId: deleted.id, sourceType: "Field" }] });
    const before = JSON.stringify(await client.discovery.findMany({ orderBy: { id: "asc" } }));
    phase = "marketing metrics";
    const result = await getMarketingOverview(client, actor, range, now);
    assert.equal(result.analytics.discoveries!.active, 6);
    assert.equal(result.analytics.contacts!.totalLogs, 2);
    assert.equal(result.analytics.contacts!.uniqueDiscoveries, 1);
    assert.equal(result.analytics.tasks!.overdue, 1);
    assert.equal(result.analytics.sources!.totalCurrentSources, 2);
    assert.equal(result.signals!.history.find((h) => h.key === "INTERESTED")!.count, 1);
    assert.equal(result.signals!.history.find((h) => h.key === "BOOKABLE")!.count, 0);
    assert.equal(result.signals!.prospects.length, 3);
    assert.equal(result.signals!.warmWithoutTask, 1);
    assert.equal(result.signals!.missingOutcomes, 1);
    assert.equal(result.signals!.previousContacts, 1);
    assert.equal(result.signals!.withoutSource, 5);
    assert.deepEqual(result.signals!.quality, { missingPhone: 3, missingOwner: 5, missingPropertyName: 1, missingArea: 5, missingTrailRoutes: 4, missingType: 5, staleRecords: 1 });
    assert.deepEqual(result.signals!.trailRoutes.map(({ key, count }) => ({ key, count })), [{ key: routeA.id, count: 2 }, { key: routeB.id, count: 1 }]);
    assert.equal(result.signals!.areaRoutes.length, 3);
    assert.equal(result.signals!.areaRoutes.find((row) => row.areaId === area.id && row.routeKey === routeA.id)!.count, 1);
    assert.equal(result.signals!.areaRoutes.find((row) => row.areaId === area.id)!.areaIsActive, false);
    assert.equal(result.signals!.areaRoutes.find((row) => row.areaId === null)!.count, 1);
    const viewer = await getMarketingOverview(client, { ...actor, permissions: ["ANALYTICS_VIEW", "DISCOVERY_VIEW"] }, range, now);
    assert.equal(viewer.analytics.contacts, null); assert.equal(viewer.analytics.tasks, null); assert.equal(viewer.analytics.sources, null);
    assert.equal(viewer.signals!.previousContacts, null); assert.equal(viewer.signals!.warmWithoutTask, null); assert.equal(viewer.signals!.withoutSource, null);
    assert.equal(JSON.stringify(await client.discovery.findMany({ orderBy: { id: "asc" } })), before);
    assert.equal(await client.auditLog.count(), 0);
    const requestUrl = "http://localhost:3000/api/marketing/overview";
    phase = "marketing API";
    assert.equal((await GET(new Request(requestUrl))).status, 401);
    const session = await createSession(user.id, {}, client);
    const headers = { cookie: `${SESSION_COOKIE_NAME}=${session.rawToken}` };
    const response = await GET(new Request(requestUrl, { headers }));
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await GET(new Request(`${requestUrl}?preset=last30&unexpected=1`, { headers }))).status, 400);
    assert.equal((await GET(new Request(`${requestUrl}?preset=custom&from=2099-01-01&to=2099-01-02`, { headers }))).status, 400);
    const { createDiscovery, updateDiscovery, getDiscovery, listDiscoveries } = await import("../src/server/discoveries/discovery-management");
    phase = "route service persistence";
    const routeProperty = await createDiscovery(client, actor, { propertyName: "Route persistence test", trailRouteIds: [routeC.id, routeD.id, routeC.id] });
    assert.deepEqual(routeProperty.trailRoutes, ["Route C", "Route D"]);
    await updateDiscovery(client, actor, routeProperty.id, { name: "Only the Detail changes" });
    assert.deepEqual((await getDiscovery(client, actor, routeProperty.id)).trailRoutes, ["Route C", "Route D"]);
    assert.deepEqual((await listDiscoveries(client, actor, {})).discoveries.find(({ id }) => id === routeProperty.id)!.trailRoutes, ["Route C", "Route D"]);
    const { PATCH } = await import("../src/app/api/discoveries/[id]/route");
    phase = "route API persistence";
    const patch = (body: unknown, signedIn = true) => PATCH(new Request(`http://localhost:3000/api/discoveries/${routeProperty.id}`, { method: "PATCH", headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(signedIn ? headers : {}) }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: routeProperty.id }) });
    assert.equal((await patch({ trailRouteIds: [routeE.id, routeF.id] })).status, 200);
    assert.deepEqual((await getDiscovery(client, actor, routeProperty.id)).trailRoutes, ["Route E", "Route F"]);
    assert.equal((await patch({ trailRouteIds: null })).status, 400);
    assert.equal((await patch({ trailRouteIds: [] }, false)).status, 401);
    const editPermission = await client.permission.findUniqueOrThrow({ where: { key: "DISCOVERY_EDIT" } });
    await client.rolePermission.delete({ where: { roleId_permissionId: { roleId: role.id, permissionId: editPermission.id } } });
    assert.equal((await patch({ trailRouteIds: [] })).status, 403);
    assert.deepEqual((await getDiscovery(client, actor, routeProperty.id)).trailRoutes, ["Route E", "Route F"]);
    phase = "managed route administration and connections";
    const catalog = await import("../src/server/discovery-trail-routes/discovery-trail-route-management");
    const route = await catalog.createDiscoveryTrailRoute(client, actor, { name: "  Managed   Route ", slug: "managed-route" });
    assert.equal(route.name, "Managed Route");
    await assert.rejects(catalog.createDiscoveryTrailRoute(client, actor, { name: "managed route", slug: "different-slug" }), /already exists/);
    assert.equal((await catalog.getDiscoveryTrailRoute(client, actor, route.id)).id, route.id);
    await assert.rejects(catalog.listDiscoveryTrailRoutes(client, { ...actor, permissions: ["DISCOVERY_VIEW"] }), /Permission/);
    // Restore only the disposable test actor's edit permission for this next check.
    await client.rolePermission.create({ data: { roleId: role.id, permissionId: editPermission.id } });
    await updateDiscovery(client, actor, routeProperty.id, { trailRouteIds: [route.id] });
    await catalog.updateDiscoveryTrailRoute(client, actor, route.id, { name: "Renamed Route" });
    assert.deepEqual((await getDiscovery(client, actor, routeProperty.id)).trailRoutes, ["Renamed Route"]);
    assert.equal((await listDiscoveries(client, actor, { trailRouteId: route.id })).pagination.total, 1);
    assert.equal((await getMarketingOverview(client, actor, range, now)).signals!.trailRoutes.find((item) => item.key === route.id)!.label, "Renamed Route");
    await catalog.disableDiscoveryTrailRoute(client, actor, route.id);
    await updateDiscovery(client, actor, routeProperty.id, { trailRouteIds: [route.id] }); // Retain existing inactive assignment.
    await assert.rejects(updateDiscovery(client, actor, p2.id, { trailRouteIds: [route.id] }), /active Trail Routes/);
    assert.equal((await getMarketingOverview(client, actor, range, now)).signals!.trailRoutes.find((item) => item.key === route.id)!.count, 1);
    await catalog.enableDiscoveryTrailRoute(client, actor, route.id);
    assert.ok((await catalog.listDiscoveryTrailRoutes(client, actor, { search: "Renamed", isActive: true })).routes.some((item) => item.id === route.id));
    assert.equal(await client.auditLog.count({ where: { entityId: route.id } }), 4);
    const routeApi = await import("../src/app/api/discovery-trail-routes/route");
    const routeUrl = "http://localhost:3000/api/discovery-trail-routes";
    assert.equal((await routeApi.GET(new Request(routeUrl))).status, 401);
    assert.equal((await routeApi.GET(new Request(routeUrl, { headers }))).status, 200);
    assert.equal((await routeApi.POST(new Request(routeUrl, { method: "POST", headers: { ...headers, origin: "https://invalid.example" }, body: "{}" }))).status, 403);
    const areaEdit = await client.permission.findUniqueOrThrow({ where: { key: "AREA_EDIT" } });
    await client.rolePermission.delete({ where: { roleId_permissionId: { roleId: role.id, permissionId: areaEdit.id } } });
    await assert.rejects(catalog.updateDiscoveryTrailRoute(client, actor, route.id, { name: "Stale actor" }), /Permission/);
    assert.equal((await catalog.getDiscoveryTrailRoute(client, actor, route.id)).name, "Renamed Route");
    const permission = await client.permission.findUniqueOrThrow({ where: { key: "ANALYTICS_VIEW" } });
    await client.rolePermission.delete({ where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } } });
    assert.equal((await GET(new Request(requestUrl, { headers }))).status, 403);
    console.log("Marketing PostgreSQL/API integration passed: additive migration preservation, multi-route CRUD and API permissions, distinct route/Area coverage, source fallback, active parents, history, date boundaries, read-only analytics, no-store and revoked access.");
  } finally {
    await client.$disconnect();
    await appClient?.$disconnect();
    if (created) { await sql(`DROP SCHEMA "${schema}" CASCADE;`); console.log("Removed only the disposable marketing test schema and its synthetic fixtures."); }
  }
}
main().catch((error: unknown) => {
  console.error(`Marketing integration check failed during ${phase}; no credentials are logged.`);
  if (error instanceof assert.AssertionError) console.error(error.message);
  else if (error && typeof error === "object" && "code" in error) console.error(`Error code: ${String(error.code)}`);
  process.exitCode = 1;
});

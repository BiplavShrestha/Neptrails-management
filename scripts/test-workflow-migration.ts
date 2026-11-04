import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaClient, type DiscoveryStatus } from "@prisma/client";

// Opt-in, one-shot rehearsal. Restore a PRE-Task-1 backup into a NEW local copy,
// run `seed`, deploy migrations to that copy, then run `verify`.
// No migrations, database creation, source writes or cleanup happen in this script.
// Usage: node --env-file=.env --import tsx scripts/test-workflow-migration.ts seed|verify neptrails_task1_matrix_<suffix>
const [mode, database] = process.argv.slice(2);
assert.ok(mode === "seed" || mode === "verify", "Choose seed or verify.");
assert.match(database ?? "", /^neptrails_task1_matrix_[a-z0-9_]+$/, "A disposable matrix database is required.");
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55432");
url.pathname = `/${database}`;
url.searchParams.set("schema", "public");
process.env.DATABASE_URL = url.toString();
process.env.DIRECT_URL = url.toString();
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
const client = new PrismaClient({ log: [] });
const prefix = "__task1_matrix__";
const mapping: Record<string, { state: "AUTOMATIC" | "PENDING" | "EXCLUDED"; status: DiscoveryStatus }> = {
  DISCOVERED: { state: "AUTOMATIC", status: "DISCOVERED" },
  VERIFIED: { state: "AUTOMATIC", status: "VERIFICATION_CONTACT" },
  CONTACTED: { state: "AUTOMATIC", status: "VERIFICATION_CONTACT" },
  OWNERSHIP_REQUESTED: { state: "AUTOMATIC", status: "OWNERSHIP_CLAIM" },
  OWNERSHIP_TAKEN: { state: "AUTOMATIC", status: "OWNERSHIP_CLAIM" },
  BOOKABLE: { state: "AUTOMATIC", status: "MAKING_BOOKABLE" },
};
for (const status of ["PUBLISHED", "FOLLOW_UP", "INTERESTED", "ONBOARDING", "LISTED", "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED"] as const) {
  mapping[status] = { state: "PENDING", status };
}
for (const status of ["REMOVED", "INVALID", "DUPLICATE"] as const) {
  mapping[status] = { state: "EXCLUDED", status };
}
const fixed = new Date("2026-01-01T00:00:00Z");
const later = new Date("2026-01-31T00:00:00Z");
function pass(label: string) { console.log(`PASS: ${label}`); }

async function seed() {
  const [{ present }] = await client.$queryRaw<Array<{ present: boolean }>>`SELECT to_regclass('public."DiscoveryWorkflowMigration"') IS NOT NULL AS present`;
  assert.equal(present, false, "Seed only a fresh pre-migration copy.");
  assert.equal(await client.discovery.count({ where: { name: { startsWith: prefix } } }), 0);
  await client.$transaction(async (tx) => {
    for (const original of Object.keys(mapping)) {
      for (const deleted of [false, true]) {
        await tx.discovery.create({ data: {
          name: `${prefix}${original}_${deleted}`, status: original as DiscoveryStatus,
          finalpointFid: "matrix-source-duplicate", sourceDiscoveryId: randomUUID(),
          details: "Synthetic Task 1 migration fixture", createdAt: fixed, updatedAt: fixed,
          deletedAt: deleted ? fixed : null, purgeAfter: deleted ? later : null,
        }, select: { id: true } });
      }
    }
  });
  pass("34 fixtures: all 17 legacy statuses, active and soft-deleted variants");
}

async function verify() {
  // Dynamic imports happen only after DATABASE_URL is locked to the copy.
  const { prisma } = await import("../src/lib/db/prisma");
  const { authUserSelect, toAuthUser } = await import("../src/server/auth/permissions");
  const { AuthError } = await import("../src/server/auth/errors");
  const { listWorkflowMigrations, getWorkflowMigration, decideWorkflowMigration } = await import("../src/server/discoveries/workflow-migration");
  const { changeDiscoveryStatus } = await import("../src/server/discoveries/discovery-status-workflow");
  const { createContactLog, updateContactLog } = await import("../src/server/discoveries/contact-logs");
  const { listDiscoveries } = await import("../src/server/discoveries/discovery-management");
  const { getDashboardData } = await import("../src/server/analytics/dashboard");
  const { getDashboardDrilldown } = await import("../src/server/analytics/dashboard-drilldown");
  const { getOperationalAnalytics } = await import("../src/server/analytics/operational-analytics");
  const { getMarketingOverview } = await import("../src/server/marketing/marketing-overview");
  const { resolveAnalyticsDateRange } = await import("../src/server/analytics/date-range");
  const { createSession } = await import("../src/server/auth/session");
  const { SESSION_COOKIE_NAME } = await import("../src/server/auth/config");
  const queueApi = await import("../src/app/api/discoveries/migration-review/route");
  const decisionApi = await import("../src/app/api/discoveries/migration-review/[id]/route");
  const { hash, argon2id } = await import("argon2");
  const active = ["DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE"] as const;
  try {
    const fixtures = await client.discovery.findMany({ where: { name: { startsWith: prefix } }, include: { workflowMigration: { include: { decisions: true } }, statusHistory: true } });
    assert.equal(fixtures.length, 34);
    for (const original of Object.keys(mapping)) {
      for (const deleted of [false, true]) {
        const row = fixtures.find((r) => r.name === `${prefix}${original}_${deleted}`)!;
        const expected = mapping[original];
        assert.ok(row);
        assert.equal(row.status, expected.status);
        assert.equal(row.workflowMigration?.originalStatus, original);
        assert.equal(row.workflowMigration?.state, expected.state);
        assert.equal(row.workflowMigration?.version, 0);
        assert.equal(row.workflowMigration?.decisions.length, expected.state === "AUTOMATIC" ? 1 : 0);
        assert.equal(row.statusHistory.length, expected.status !== original ? 1 : 0);
        assert.equal(row.deletedAt?.toISOString() ?? null, deleted ? fixed.toISOString() : null);
        assert.equal(row.purgeAfter?.toISOString() ?? null, deleted ? later.toISOString() : null);
        assert.equal(row.finalpointFid, "matrix-source-duplicate");
        assert.ok(row.sourceDiscoveryId);
        assert.equal(row.details, "Synthetic Task 1 migration fixture");
      }
    }
    pass("all 34 automatic/pending/excluded mappings, source fields, deletion dates and history counts");
    const fixture = (status: string, deleted = false) => fixtures.find((r) => r.name === `${prefix}${status}_${deleted}`)!.id;
    const permissions = await client.permission.findMany({ select: { id: true } });
    const employeeRole = await client.role.create({ data: { name: `MATRIX_EMPLOYEE_${randomUUID()}`, rolePermissions: { create: permissions.map((p) => ({ permissionId: p.id })) } } });
    const passwordHash = await hash(randomBytes(32), { type: argon2id });
    async function user(roleName: string) {
      const role = await client.role.findUniqueOrThrow({ where: { name: roleName } });
      return toAuthUser(await client.user.create({ data: { name: "Task 1 rehearsal user", email: `matrix-${randomUUID()}@example.invalid`, passwordHash, userRoles: { create: { roleId: role.id } } }, select: authUserSelect }));
    }
    const admin = await user("ADMIN");
    const superAdmin = await user("SUPER_ADMIN");
    const employee = await user(employeeRole.name);
    const revoked = await user("ADMIN");
    async function rejects(promise: Promise<unknown>, code: string) {
      await assert.rejects(promise, (e: unknown) => e instanceof AuthError && e.code === code);
    }
    const pendingId = fixture("FOLLOW_UP");
    const snapshot = async (id: string) => {
      const record = await client.discoveryWorkflowMigration.findUniqueOrThrow({ where: { discoveryId: id }, include: { discovery: true } });
      return { expectedVersion: record.version, expectedStatus: record.discovery.status, expectedUpdatedAt: record.discovery.updatedAt.toISOString() };
    };
    const evidence = async (id: string) => ({
      decisions: await client.discoveryWorkflowMigrationDecision.count({ where: { discoveryId: id } }),
      history: await client.discoveryStatusHistory.count({ where: { discoveryId: id } }),
      audits: await client.auditLog.count({ where: { entityId: id } }),
      contacts: await client.contactLog.count({ where: { discoveryId: id } }),
    });
    await rejects(listWorkflowMigrations(client, employee, { state: "PENDING", page: 1 }), "NOT_AUTHORIZED");
    await rejects(getWorkflowMigration(client, employee, pendingId), "NOT_AUTHORIZED");
    await rejects(decideWorkflowMigration(client, employee, pendingId, { ...await snapshot(pendingId), action: "assign", status: "DISCOVERED" }), "NOT_AUTHORIZED");
    await rejects(listWorkflowMigrations(client, { ...admin, isActive: false }, { state: "PENDING", page: 1 }), "NOT_AUTHENTICATED");
    await rejects(listWorkflowMigrations(client, { ...admin, mustChangePassword: true }, { state: "PENDING", page: 1 }), "PASSWORD_CHANGE_REQUIRED");
    await client.userRole.deleteMany({ where: { userId: revoked.id } });
    await rejects(decideWorkflowMigration(client, revoked, pendingId, { ...await snapshot(pendingId), action: "assign", status: "DISCOVERED" }), "NOT_AUTHORIZED");
    pass("employee denied despite permissions; inactive/password-required accounts and revoked admin rejected");
    for (const actor of [admin, superAdmin]) {
      const queue = await listWorkflowMigrations(client, actor, { state: "PENDING", page: 1, search: prefix, originalStatus: "FOLLOW_UP" });
      assert.equal(queue.total, 1);
      assert.equal(queue.records[0].discoveryId, pendingId);
      const automatic = await listWorkflowMigrations(client, actor, { state: "AUTOMATIC", page: 1 });
      assert.equal(automatic.records.length, 20);
      const page2 = await listWorkflowMigrations(client, actor, { state: "AUTOMATIC", page: 2 });
      assert.ok(page2.records.every((r) => !automatic.records.some((s) => r.discoveryId === s.discoveryId)));
    }
    pass("Admin/Super Admin queue search, original-status filtering and distinct 20-record pages");

    const beforeBlocked = await evidence(pendingId);
    await rejects(changeDiscoveryStatus(client, admin, pendingId, { targetStatus: "DISCOVERED" }), "STATUS_TRANSITION_NOT_ALLOWED");
    await rejects(createContactLog(client, admin, pendingId, { contactedAt: fixed.toISOString(), contactMode: "Phone", statusTransition: { status: "DISCOVERED" } }), "STATUS_TRANSITION_NOT_ALLOWED");
    assert.deepEqual(await evidence(pendingId), beforeBlocked);
    const stale = await snapshot(pendingId);
    const decision = await decideWorkflowMigration(client, admin, pendingId, { ...stale, action: "assign", status: "MAKING_BOOKABLE" });
    assert.equal(decision.changed, true);
    await rejects(decideWorkflowMigration(client, admin, pendingId, { ...stale, action: "assign", status: "DISCOVERED" }), "STATUS_HISTORY_CHANGED");
    const beforeCorrection = await client.discoveryWorkflowMigrationDecision.findMany({ where: { discoveryId: pendingId }, orderBy: { version: "asc" } });
    const reason = "Correction evidence. ".repeat(100).trim();
    await decideWorkflowMigration(client, superAdmin, pendingId, { ...await snapshot(pendingId), action: "correct", status: "OWNERSHIP_CLAIM", reason });
    const decisions = await client.discoveryWorkflowMigrationDecision.findMany({ where: { discoveryId: pendingId }, orderBy: { version: "asc" } });
    assert.deepEqual(decisions.slice(0, 1), beforeCorrection);
    assert.deepEqual(decisions.map((d) => d.version), [1, 2]);
    assert.equal(decisions[1].reason, reason);
    assert.equal(decisions[1].reviewerId, superAdmin.id);
    assert.equal(decisions[1].reviewerName, superAdmin.name);
    const correctionAudit = await client.auditLog.findFirstOrThrow({ where: { entityId: pendingId, action: "DISCOVERY_MIGRATION_CORRECT" } });
    assert.equal((correctionAudit.metadata as { reason: string }).reason, reason);
    assert.equal(await client.discoveryStatusHistory.count({ where: { discoveryId: pendingId, reason } }), 1);
    const beforeNoop = await evidence(pendingId);
    assert.equal((await decideWorkflowMigration(client, admin, pendingId, { ...await snapshot(pendingId), action: "correct", status: "OWNERSHIP_CLAIM" })).changed, false);
    assert.deepEqual(await evidence(pendingId), beforeNoop);
    pass("pending bypass blocked; assignment/correction append full evidence; stale decisions and no-ops are safe");

    const autoId = fixture("CONTACTED");
    const originalAuto = await client.discoveryWorkflowMigrationDecision.findMany({ where: { discoveryId: autoId } });
    await decideWorkflowMigration(client, admin, autoId, { ...await snapshot(autoId), action: "correct", status: "DISCOVERED" });
    assert.deepEqual(await client.discoveryWorkflowMigrationDecision.findMany({ where: { discoveryId: autoId, version: 0 } }), originalAuto);
    const removedId = fixture("REMOVED");
    await rejects(decideWorkflowMigration(client, admin, removedId, { ...await snapshot(removedId), action: "assign", status: "DISCOVERED" }), "VALIDATION_ERROR");
    await decideWorkflowMigration(client, admin, removedId, { ...await snapshot(removedId), action: "restore", status: "DISCOVERED" });
    assert.equal((await getWorkflowMigration(client, admin, removedId)).originalStatus, "REMOVED");
    await rejects(decideWorkflowMigration(client, admin, fixture("REMOVED", true), { ...await snapshot(fixture("REMOVED", true)), action: "restore", status: "DISCOVERED" }), "DISCOVERY_NOT_FOUND");
    pass("automatic correction preserves original decision; excluded restoration is explicit and keeps soft-deleted records deleted");

    const raceId = fixture("LISTED");
    const raceInput = { ...await snapshot(raceId), action: "assign" };
    const race = await Promise.allSettled([
      decideWorkflowMigration(client, admin, raceId, { ...raceInput, status: "DISCOVERED" }),
      decideWorkflowMigration(client, superAdmin, raceId, { ...raceInput, status: "MAKING_BOOKABLE" }),
    ]);
    assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
    const conflict = race.find((r) => r.status === "rejected");
    assert.ok(conflict?.status === "rejected" && conflict.reason instanceof AuthError && conflict.reason.code === "STATUS_HISTORY_CHANGED");
    const outdated = await snapshot(pendingId);
    await changeDiscoveryStatus(client, admin, pendingId, { targetStatus: "DISCOVERED" });
    await rejects(decideWorkflowMigration(client, admin, pendingId, { ...outdated, action: "correct", status: "MAKING_BOOKABLE" }), "STATUS_HISTORY_CHANGED");
    const oldTimestamp = await snapshot(pendingId);
    await client.discovery.update({ where: { id: pendingId }, data: { details: "Edited while review was open", updatedAt: new Date(Date.now() + 1000) } });
    await rejects(decideWorkflowMigration(client, admin, pendingId, { ...oldTimestamp, action: "correct", status: "MAKING_BOOKABLE" }), "STATUS_HISTORY_CHANGED");
    pass("concurrent review yields one commit/one conflict; status and timestamp changes invalidate stale reviews");

    const failingClient = client.$extends({ query: { auditLog: { create() {
      throw new Error("Injected rehearsal audit failure");
    } } } }) as unknown as PrismaClient;
    const rollbackId = fixture("VERIFIED");
    const rollbackSnapshot = await snapshot(rollbackId);
    const rollbackEvidence = await evidence(rollbackId);
    await assert.rejects(decideWorkflowMigration(failingClient, admin, rollbackId, { ...rollbackSnapshot, action: "correct", status: "MAKING_BOOKABLE" }), /Injected rehearsal audit failure/);
    assert.deepEqual(await snapshot(rollbackId), rollbackSnapshot);
    assert.deepEqual(await evidence(rollbackId), rollbackEvidence);
    await assert.rejects(createContactLog(failingClient, admin, rollbackId, { contactedAt: fixed.toISOString(), contactMode: "Phone", outcome: "Interested" }), /Injected rehearsal audit failure/);
    assert.deepEqual(await evidence(rollbackId), rollbackEvidence);
    pass("failed audit rolls back status, version, decision, history and contact writes in real transactions");

    const transitionId = fixture("DISCOVERED");
    for (const from of active) for (const to of active) {
      await changeDiscoveryStatus(client, admin, transitionId, { targetStatus: from });
      const before = await evidence(transitionId);
      const result = await changeDiscoveryStatus(client, admin, transitionId, { targetStatus: to });
      const after = await evidence(transitionId);
      assert.equal(after.history - before.history, from === to ? 0 : 1);
      assert.equal(after.audits - before.audits, from === to ? 0 : 1);
      assert.equal(result.status, to);
      assert.equal(result.history?.reason ?? null, null);
    }
    await rejects(changeDiscoveryStatus(client, { ...admin, permissions: [] }, transitionId, { targetStatus: "DISCOVERED" }), "NOT_AUTHORIZED");
    await assert.rejects(client.discovery.update({ where: { id: transitionId }, data: { status: "BOOKABLE" } }), /four-state workflow/);
    await assert.rejects(client.discovery.create({ data: { name: "Rejected legacy insertion", status: "INVALID" } }), /four-state workflow/);
    pass("all 16 state combinations, optional reasons, no-op history and database legacy-write guard");

    const contactInput = { contactedAt: "2026-03-01T00:00:00Z", contactMode: "Phone" };
    const first = await createContactLog(client, admin, transitionId, { ...contactInput, outcome: " Interested " });
    assert.equal(first.contact.outcome, "Interested");
    const second = await createContactLog(client, admin, transitionId, { ...contactInput, outcome: "Very Interested" });
    await updateContactLog(client, admin, transitionId, second.contact.id, { outcome: "Not Interested" });
    const contactAudit = await client.auditLog.findFirstOrThrow({ where: { entityId: second.contact.id, action: "CONTACT_LOG_UPDATED" } });
    assert.equal((contactAudit.oldValue as { outcome: string }).outcome, "Very Interested");
    assert.equal((contactAudit.newValue as { outcome: string }).outcome, "Not Interested");
    await rejects(createContactLog(client, admin, transitionId, { ...contactInput, outcome: "x".repeat(501) }), "VALIDATION_ERROR");
    const hidden = { ...admin, permissions: admin.permissions.filter((p) => p !== "CONTACT_VIEW") };
    assert.equal(Object.hasOwn((await getWorkflowMigration(client, hidden, transitionId)).discovery, "contactLogs"), false);
    pass("feedback trimming, length validation, edit audit and CONTACT_VIEW privacy");

    const activeCount = await client.discovery.count({ where: { deletedAt: null, status: { in: [...active] } } });
    assert.equal((await listDiscoveries(client, admin)).pagination.total, activeCount);
    assert.equal((await listDiscoveries(client, admin, { status: "FOLLOW_UP" })).pagination.total, 0);
    const dashboard = await getDashboardData(client, admin);
    assert.equal(dashboard.discoverySummary?.activeDiscoveries, activeCount);
    for (const [index, key] of (["discovery", "verificationContact", "ownershipClaim", "makingBookable"] as const).entries()) {
      const count = await client.discovery.count({ where: { deletedAt: null, status: active[index] } });
      assert.equal(dashboard.discoverySummary?.[key], count);
      assert.equal((await getDashboardDrilldown(client, admin, key, 1)).total, count);
    }
    const range = resolveAnalyticsDateRange({ preset: "last30" });
    assert.equal((await getOperationalAnalytics(client, admin, range)).discoveries?.active, activeCount);
    assert.equal((await getMarketingOverview(client, admin, range)).analytics.discoveries?.active, activeCount);
    pass("normal lists, four dashboard cards/drilldowns, operational analytics and marketing agree on active scope");

    const adminSession = await createSession(admin.id, {}, client);
    const employeeSession = await createSession(employee.id, {}, client);
    const headers = (token: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${token}`, origin: "http://localhost:3000", "content-type": "application/json" });
    const base = "http://localhost:3000/api/discoveries/migration-review";
    assert.equal((await queueApi.GET(new Request(base))).status, 401);
    assert.equal((await queueApi.GET(new Request(base, { headers: headers(employeeSession.rawToken) }))).status, 403);
    assert.equal((await queueApi.GET(new Request(`${base}?state=PENDING&page=1`, { headers: headers(adminSession.rawToken) }))).status, 200);
    assert.equal((await queueApi.GET(new Request(`${base}?sort=raw_sql`, { headers: headers(adminSession.rawToken) }))).status, 400);
    const apiId = fixture("ONBOARDING");
    const context = { params: Promise.resolve({ id: apiId }) };
    const body = JSON.stringify({ ...await snapshot(apiId), action: "assign", status: "VERIFICATION_CONTACT" });
    assert.equal((await decisionApi.GET(new Request(`${base}/${apiId}`, { headers: headers(adminSession.rawToken) }), context)).status, 200);
    assert.equal((await decisionApi.POST(new Request(`${base}/${apiId}`, { method: "POST", headers: { ...headers(adminSession.rawToken), origin: "https://untrusted.example" }, body }), context)).status, 403);
    assert.equal((await decisionApi.POST(new Request(`${base}/${apiId}`, { method: "POST", headers: headers(employeeSession.rawToken), body }), context)).status, 403);
    assert.equal((await decisionApi.POST(new Request(`${base}/${apiId}`, { method: "POST", headers: headers(adminSession.rawToken), body }), context)).status, 200);
    assert.equal((await decisionApi.POST(new Request(`${base}/${apiId}`, { method: "POST", headers: headers(adminSession.rawToken), body }), context)).status, 409);
    await client.session.updateMany({ where: { id: { in: [adminSession.id, employeeSession.id] } }, data: { revokedAt: new Date() } });
    pass("real-session APIs: 401/403 access, strict query validation, origin checks, successful decision and stale 409");
  } finally {
    await prisma.$disconnect();
  }
}

(mode === "seed" ? seed() : verify())
  .catch((error: unknown) => {
    // Never print objects containing users, sessions, URLs or full database rows.
    console.error("Workflow rehearsal failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  })
  .finally(() => client.$disconnect());

import { ACTIVE_DISCOVERY_WHERE } from "@/lib/discovery-workflow";
import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryClaimStatus,
  DiscoveryStatus,
  DiscoveryTaskStatus,
  VerificationResult,
  type PrismaClient,
} from "@prisma/client";

import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import { resolveAnalyticsDateRange } from "./date-range";
import { getOperationalAnalytics } from "./operational-analytics";

const NOW = new Date("2026-10-06T10:00:00.000Z");
const RANGE = resolveAnalyticsDateRange(
  { preset: "custom", from: "2026-10-01", to: "2026-10-06" },
  NOW,
);

function actor(permissions: string[], roleName = "ANALYST"): AuthUser {
  return {
    id: "actor-id",
    name: "Analytics Tester",
    email: "analytics@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "role-id", name: roleName }],
    permissions,
  };
}

class FakeAnalyticsDatabase {
  discoveryCountCalls: Array<{ where: Record<string, unknown> }> = [];
  contactCountWheres: Record<string, unknown>[] = [];
  taskCountWheres: Record<string, unknown>[] = [];
  claimCountWheres: Record<string, unknown>[] = [];
  verificationCountWheres: Record<string, unknown>[] = [];
  contactCalls = 0;
  taskCalls = 0;
  readonly client: PrismaClient;

  constructor() {
    this.client = {
      discovery: {
        count: async (arguments_: { where: Record<string, unknown> }) => {
          this.discoveryCountCalls.push(structuredClone(arguments_));
          const where = arguments_.where;
          if ("contactLogs" in where) {
            const contactLogs = where.contactLogs as { some: Record<string, unknown> };
            return "contactedAt" in contactLogs.some ? 1 : 2;
          }
          return "createdAt" in where ? 1 : 5;
        },
        groupBy: async ({ by }: { by: string[] }) => {
          if (by.includes("status")) {
            return [
              { status: DiscoveryStatus.OWNERSHIP_CLAIM, _count: { _all: 2 } },
              { status: DiscoveryStatus.DISCOVERED, _count: { _all: 1 } },
              { status: DiscoveryStatus.MAKING_BOOKABLE, _count: { _all: 2 } },
            ];
          }
          if (by.includes("typeId")) {
            return [
              { typeId: "type-inactive", _count: { _all: 3 } },
              { typeId: null, _count: { _all: 2 } },
            ];
          }
          return [
            { areaId: "area-inactive", _count: { _all: 4 } },
            { areaId: null, _count: { _all: 1 } },
          ];
        },
        findMany: async () => [{ createdAt: new Date("2026-10-01T00:00:00.000Z") }],
      },
      discoveryType: {
        findMany: async () => [{ id: "type-inactive", name: "Former Type", isActive: false }],
      },
      discoveryArea: {
        findMany: async () => [{ id: "area-inactive", name: "Former Area", isActive: false }],
      },
      discoveryStatusHistory: {
        count: async () => 2,
        groupBy: async ({ by }: { by: string[] }) =>
          by.includes("previousStatus")
            ? [
                {
                  previousStatus: DiscoveryStatus.VERIFICATION_CONTACT,
                  newStatus: DiscoveryStatus.OWNERSHIP_CLAIM,
                  _count: { _all: 2 },
                },
              ]
            : [{ newStatus: DiscoveryStatus.OWNERSHIP_CLAIM, _count: { _all: 2 } }],
        findMany: async () => [{ changedAt: new Date("2026-10-02T08:00:00.000Z") }],
      },
      contactLog: {
        count: async ({ where }: { where: Record<string, unknown> }) => {
          this.contactCalls += 1;
          this.contactCountWheres.push(structuredClone(where));
          return 3;
        },
        groupBy: async ({ by }: { by: string[] }) => {
          this.contactCalls += 1;
          if (by.includes("contactMode")) return [{ contactMode: "Phone", _count: { _all: 3 } }];
          if (by.includes("attemptState")) return [{ attemptState: "Reached", _count: { _all: 2 } }, { attemptState: null, _count: { _all: 1 } }];
          return [{ outcome: "Follow Up", _count: { _all: 2 } }, { outcome: null, _count: { _all: 1 } }];
        },
        findMany: async () => {
          this.contactCalls += 1;
          return [
            { contactedAt: new Date("2026-10-02T09:00:00.000Z") },
            { contactedAt: new Date("2026-10-02T10:00:00.000Z") },
            { contactedAt: new Date("2026-10-03T10:00:00.000Z") },
          ];
        },
      },
      discoveryTask: {
        groupBy: async () => {
          this.taskCalls += 1;
          return [
            { status: DiscoveryTaskStatus.PENDING, _count: { _all: 3 } },
            { status: DiscoveryTaskStatus.COMPLETED, _count: { _all: 2 } },
            { status: DiscoveryTaskStatus.CANCELLED, _count: { _all: 1 } },
          ];
        },
        count: async ({ where }: { where: Record<string, unknown> }) => {
          this.taskCalls += 1;
          this.taskCountWheres.push(structuredClone(where));
          if ("dueAt" in where) return 1;
          if ("completedAt" in where) return 2;
          return 4;
        },
        findMany: async () => {
          this.taskCalls += 1;
          return [
            { completedAt: new Date("2026-10-04T10:00:00.000Z") },
            { completedAt: new Date("2026-10-05T10:00:00.000Z") },
          ];
        },
      },
      discoveryClaim: {
        groupBy: async () => [
          { claimStatus: DiscoveryClaimStatus.PENDING, _count: { _all: 2 } },
          { claimStatus: DiscoveryClaimStatus.APPROVED, _count: { _all: 1 } },
          { claimStatus: DiscoveryClaimStatus.REJECTED, _count: { _all: 1 } },
        ],
        count: async ({ where }: { where: Record<string, unknown> }) => {
          this.claimCountWheres.push(structuredClone(where));
          if ("requestedAt" in where) return 4;
          return 1;
        },
        findMany: async () => [{ requestedAt: new Date("2026-10-05T12:00:00.000Z") }],
      },
      discoveryVerification: {
        count: async ({ where }: { where: Record<string, unknown> }) => {
          this.verificationCountWheres.push(structuredClone(where));
          return 3;
        },
        groupBy: async () => [
          { result: VerificationResult.VERIFIED, _count: { _all: 1 } },
          { result: VerificationResult.FAILED, _count: { _all: 1 } },
          { result: VerificationResult.NEEDS_REVIEW, _count: { _all: 1 } },
        ],
      },
      discoverySource: {
        groupBy: async () => [
          { sourceType: "FIELD_SURVEY", _count: { _all: 2 } },
          { sourceType: null, _count: { _all: 1 } },
        ],
      },
    } as unknown as PrismaClient;
  }
}

const ALL_ANALYTICS_PERMISSIONS = [
  "ANALYTICS_VIEW",
  "DISCOVERY_VIEW",
  "CONTACT_VIEW",
  "TASK_VIEW",
  "CLAIM_VIEW",
  "VERIFICATION_VIEW",
  "SOURCE_VIEW",
];

test("Analytics requires ANALYTICS_VIEW and never bypasses permission by Role name", async () => {
  const database = new FakeAnalyticsDatabase();
  await assert.rejects(
    getOperationalAnalytics(database.client, actor([], "SUPER_ADMIN"), RANGE, NOW),
    (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
});

test("analytics keeps Ever Contacted distinct from current status and Contact event totals", async () => {
  const database = new FakeAnalyticsDatabase();
  const result = await getOperationalAnalytics(
    database.client,
    actor(ALL_ANALYTICS_PERMISSIONS),
    RANGE,
    NOW,
  );

  assert.equal(result.discoveries?.active, 5);
  assert.equal(result.discoveries?.everContacted, 2);
  assert.equal(result.contacts?.totalLogs, 3);
  assert.equal(result.contacts?.uniqueDiscoveries, 1);
  const everContactedCall = database.discoveryCountCalls.find(({ where }) => {
    const contactLogs = where.contactLogs as { some?: Record<string, unknown> } | undefined;
    return contactLogs && Object.keys(contactLogs.some ?? {}).length === 0;
  });
  assert.deepEqual(everContactedCall, {
    where: { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: {} } },
  });
  assert.doesNotMatch(JSON.stringify(everContactedCall), /CONTACTED/);
});

test("Discovery analytics preserves inactive linked values, unassigned rows, and current status semantics", async () => {
  const database = new FakeAnalyticsDatabase();
  const result = await getOperationalAnalytics(database.client, actor(ALL_ANALYTICS_PERMISSIONS), RANGE, NOW);
  assert.deepEqual(result.discoveries?.typeBreakdown, [
    { key: "type-inactive", label: "Former Type", count: 3, isActive: false },
    { key: "unassigned", label: "Unassigned", count: 2, isActive: null },
  ]);
  assert.deepEqual(result.discoveries?.areaBreakdown, [
    { key: "area-inactive", label: "Former Area", count: 4, isActive: false },
    { key: "unassigned", label: "Unassigned", count: 1, isActive: null },
  ]);
  assert.equal(
    result.discoveries?.statusBreakdown.find(({ status }) => status === DiscoveryStatus.OWNERSHIP_CLAIM)?.count,
    2,
  );
  assert.equal(result.discoveries?.transitionCount, 2);
  assert.deepEqual(result.discoveries?.transitionPairs[0], {
    previousStatus: DiscoveryStatus.VERIFICATION_CONTACT,
    newStatus: DiscoveryStatus.OWNERSHIP_CLAIM,
    count: 2,
  });
});

test("Task, Claim, Verification, Source, and time-series analytics use real grouped results", async () => {
  const database = new FakeAnalyticsDatabase();
  const result = await getOperationalAnalytics(database.client, actor(ALL_ANALYTICS_PERMISSIONS), RANGE, NOW);
  assert.equal(result.tasks?.pending, 3);
  assert.equal(result.tasks?.overdue, 1);
  assert.equal(result.tasks?.createdInRange, 4);
  assert.equal(result.tasks?.completedInRange, 2);
  assert.equal(
    result.tasks?.current.find(({ status }) => status === DiscoveryTaskStatus.COMPLETED)?.count,
    2,
  );
  assert.equal(
    result.tasks?.current.find(({ status }) => status === DiscoveryTaskStatus.CANCELLED)?.count,
    1,
  );
  assert.equal(result.claims?.pending, 2);
  assert.equal(result.claims?.requestedInRange, 4);
  assert.equal(result.claims?.approvedInRange, 1);
  assert.equal(result.claims?.rejectedInRange, 1);
  assert.equal(result.verifications?.totalInRange, 3);
  assert.deepEqual(result.verifications?.results.map(({ count }) => count), [1, 1, 1]);
  assert.equal(result.sources?.totalCurrentSources, 3);
  assert.ok(result.timeSeries.buckets.some(({ values }) => values.contacts === 2));
  assert.ok(result.timeSeries.series.some(({ key }) => key === "tasksCompleted"));
  assert.deepEqual(
    database.taskCountWheres.find((where) => "dueAt" in where)?.dueAt,
    { lt: NOW },
  );
  assert.ok(
    database.taskCountWheres.every(
      (where) => where.deletedAt === null && JSON.stringify(where.discovery) === JSON.stringify({ deletedAt: null, status: { in: ["DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE"] } }),
    ),
  );
  assert.deepEqual(database.contactCountWheres[0]?.contactedAt, {
    gte: RANGE.from,
    lt: RANGE.toExclusive,
  });
  assert.ok(database.claimCountWheres.some((where) => "requestedAt" in where));
  assert.equal(
    database.claimCountWheres.filter((where) => "reviewedAt" in where).length,
    2,
  );
  assert.deepEqual(database.verificationCountWheres[0]?.verifiedAt, {
    gte: RANGE.from,
    lt: RANGE.toExclusive,
  });
});

test("record-level domain permissions omit sections and avoid their queries", async () => {
  const database = new FakeAnalyticsDatabase();
  const result = await getOperationalAnalytics(
    database.client,
    actor(["ANALYTICS_VIEW", "DISCOVERY_VIEW"]),
    RANGE,
    NOW,
  );
  assert.ok(result.discoveries);
  assert.equal(result.discoveries?.everContacted, null);
  assert.equal(result.contacts, null);
  assert.equal(result.tasks, null);
  assert.equal(result.claims, null);
  assert.equal(result.verifications, null);
  assert.equal(result.sources, null);
  assert.equal(database.contactCalls, 0);
  assert.equal(database.taskCalls, 0);
  assert.equal(
    database.discoveryCountCalls.some(({ where }) => "contactLogs" in where),
    false,
  );
});

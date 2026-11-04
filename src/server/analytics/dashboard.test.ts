import { ACTIVE_DISCOVERY_WHERE } from "@/lib/discovery-workflow";
import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryStatus,
  DiscoveryTaskStatus,
  type PrismaClient,
} from "@prisma/client";

import type { AuthUser } from "@/server/auth/types";

import { getDashboardData } from "./dashboard";

const NOW = new Date("2026-10-06T10:00:00.000Z");

function actor(permissions: string[]): AuthUser {
  return {
    id: "actor-id",
    name: "Analytics Tester",
    email: "analytics@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "role-id", name: "TEST_ROLE" }],
    permissions,
  };
}

class FakeDashboardDatabase {
  discoveryCountCalls: unknown[] = [];
  taskCountCalls: unknown[] = [];
  readonly client: PrismaClient;

  constructor(private readonly zero = false) {
    this.client = {
      discovery: {
        count: async (arguments_: { where: Record<string, unknown> }) => {
          this.discoveryCountCalls.push(structuredClone(arguments_));
          return "contactLogs" in arguments_.where ? (this.zero ? 0 : 2) : this.zero ? 0 : 6;
        },
        groupBy: async () =>
          this.zero
            ? []
            : [
                { status: DiscoveryStatus.VERIFICATION_CONTACT, _count: { _all: 2 } },
                { status: DiscoveryStatus.OWNERSHIP_CLAIM, _count: { _all: 1 } },
                { status: DiscoveryStatus.DISCOVERED, _count: { _all: 2 } },
                { status: DiscoveryStatus.MAKING_BOOKABLE, _count: { _all: 1 } },
                { status: DiscoveryStatus.REJECTED, _count: { _all: 2 } },
              ],
        findMany: async () => [],
      },
      discoveryStatusHistory: { findMany: async () => [] },
      contactLog: {
        findMany: async (arguments_: { select?: Record<string, unknown> }) => {
          if (!arguments_.select?.attemptState || this.zero) return [];
          return [
            { discoveryId: "d1", attemptState: "No Answer", outcome: null, contactNumberKey: "9800000001" },
            { discoveryId: "d2", attemptState: " no answer ", outcome: null, contactNumberKey: "9800000001" },
            { discoveryId: "d3", attemptState: "No Answer", outcome: null, contactNumberKey: null },
            { discoveryId: "d4", attemptState: "Reached", outcome: "Wrong Number", contactNumberKey: "9800000002" },
            { discoveryId: "d5", attemptState: "Reached", outcome: "wrong number", contactNumberKey: "9800000003" },
          ];
        },
      },
      discoveryClaim: { findMany: async () => [] },
      discoveryTask: {
        count: async (arguments_: { where: Record<string, unknown> }) => {
          this.taskCountCalls.push(structuredClone(arguments_));
          return "dueAt" in arguments_.where ? (this.zero ? 0 : 1) : this.zero ? 0 : 3;
        },
        findMany: async () =>
          this.zero
            ? []
            : [
                {
                  id: "task-1",
                  discoveryId: "discovery-1",
                  title: "Call owner",
                  dueAt: new Date("2026-10-06T09:59:59.000Z"),
                  status: DiscoveryTaskStatus.PENDING,
                  assignedTo: { id: "user-1", name: "Field User" },
                  discovery: {
                    propertyName: "Ever Contacted Lodge",
                    name: null,
                    finalpointFid: null,
                  },
                },
              ],
      },
    } as unknown as PrismaClient;
  }
}

test("Dashboard is available with no domain permissions and executes no data queries", async () => {
  const database = new FakeDashboardDatabase();
  const result = await getDashboardData(database.client, actor([]), NOW);
  assert.equal(result.discoverySummary, null);
  assert.equal(result.contactSummary, null);
  assert.equal(result.taskSummary, null);
  assert.equal(result.recentActivity, null);
  assert.equal(database.discoveryCountCalls.length, 0);
  assert.equal(database.taskCountCalls.length, 0);
});

test("Dashboard uses active rows, current statuses, and a historical Ever Contacted relation", async () => {
  const database = new FakeDashboardDatabase();
  const result = await getDashboardData(
    database.client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW", "TASK_VIEW", "ANALYTICS_VIEW"]),
    NOW,
  );

  assert.deepEqual(result.discoverySummary && {
    active: result.discoverySummary.activeDiscoveries,
    everContacted: result.discoverySummary.everContacted,
    interested: result.discoverySummary.verificationContact,
    ownershipTaken: result.discoverySummary.ownershipClaim,
    listed: result.discoverySummary.discovery,
    bookable: result.discoverySummary.makingBookable,
    rejected: result.discoverySummary.rejected,
  }, {
    active: 6,
    everContacted: 2,
    interested: 2,
    ownershipTaken: 1,
    listed: 2,
    bookable: 1,
    rejected: 2,
  });
  const everContactedCall = database.discoveryCountCalls.find((value) =>
    JSON.stringify(value).includes("contactLogs"),
  );
  assert.deepEqual(everContactedCall, {
    where: { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: {} } },
  });
  assert.doesNotMatch(JSON.stringify(everContactedCall), /CONTACTED/);

  assert.equal(result.taskSummary?.pending, 3);
  assert.equal(result.taskSummary?.overdue, 1);
  assert.equal(result.taskSummary?.upcoming[0]?.isOverdue, true);
  assert.deepEqual(result.contactSummary, {
    noAnswerAttempts: 3,
    noAnswerNumbers: 1,
    wrongNumberAttempts: 2,
    wrongNumberNumbers: 2,
  });
  assert.ok(
    database.taskCountCalls.every((call) =>
      JSON.stringify(call).includes('"deletedAt":null'),
    ),
  );
});

test("Dashboard hides Contact, Task, and analytics-heavy sections without their permissions", async () => {
  const database = new FakeDashboardDatabase();
  const result = await getDashboardData(
    database.client,
    actor(["DISCOVERY_VIEW"]),
    NOW,
  );
  assert.equal(result.discoverySummary?.activeDiscoveries, 6);
  assert.equal(result.discoverySummary?.everContacted, null);
  assert.equal(result.discoverySummary?.workflowSnapshot, null);
  assert.equal(result.contactSummary, null);
  assert.equal(result.taskSummary, null);
  assert.equal(result.recentActivity, null);
  assert.equal(database.taskCountCalls.length, 0);
  assert.equal(
    database.discoveryCountCalls.some((value) => JSON.stringify(value).includes("contactLogs")),
    false,
  );
});

test("Dashboard returns safe zero-data results", async () => {
  const database = new FakeDashboardDatabase(true);
  const result = await getDashboardData(
    database.client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW", "TASK_VIEW", "ANALYTICS_VIEW"]),
    NOW,
  );
  assert.equal(result.discoverySummary?.activeDiscoveries, 0);
  assert.equal(result.discoverySummary?.everContacted, 0);
  assert.deepEqual(result.contactSummary, {
    noAnswerAttempts: 0,
    noAnswerNumbers: 0,
    wrongNumberAttempts: 0,
    wrongNumberNumbers: 0,
  });
  assert.equal(result.taskSummary?.pending, 0);
  assert.equal(result.taskSummary?.overdue, 0);
  assert.deepEqual(result.taskSummary?.upcoming, []);
  assert.ok(
    result.discoverySummary?.workflowSnapshot?.every(
      ({ shareOfActive }) => shareOfActive === 0,
    ),
  );
});

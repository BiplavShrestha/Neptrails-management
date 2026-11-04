import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import {
  NO_ANSWER_ATTEMPT_STATE,
  WRONG_NUMBER_OUTCOME,
} from "@/lib/contact-outcomes";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import { getDashboardData } from "./dashboard";
import {
  dashboardDrilldownPermissions,
  getDashboardDrilldown,
  isDashboardDrilldownKey,
} from "./dashboard-drilldown";

type ContactFixture = {
  id: string;
  discoveryId: string;
  contactedAt: Date;
  createdAt: Date;
  contactNumber: string | null;
  contactNumberKey: string | null;
  attemptState: string | null;
  outcome: string | null;
  details: string | null;
  createdBy: { name: string } | null;
  discovery: {
    id: string;
    fid: number;
    propertyName: string | null;
    name: string | null;
  };
};

const ACTIVE_DISCOVERY = {
  id: "discovery-active",
  fid: 451,
  propertyName: "Mountain View Lodge",
  name: "Pokhara",
};
const SECOND_DISCOVERY = {
  id: "discovery-second",
  fid: 452,
  propertyName: "Lakeside Guest House",
  name: "Pokhara",
};
const SUPERSEDED_DISCOVERY = {
  id: "discovery-superseded",
  fid: 453,
  propertyName: "Old Contact Lodge",
  name: "Pokhara",
};
const WRONG_NUMBER_DISCOVERY_1 = {
  id: "discovery-wrong-number-1",
  fid: 454,
  propertyName: "Wrong Number Lodge 1",
  name: "Pokhara",
};
const WRONG_NUMBER_DISCOVERY_2 = {
  id: "discovery-wrong-number-2",
  fid: 455,
  propertyName: "Wrong Number Lodge 2",
  name: "Pokhara",
};
const SUPERSEDED_WRONG_NUMBER_DISCOVERY = {
  id: "discovery-superseded-wrong-number",
  fid: 456,
  propertyName: "Updated Number Lodge",
  name: "Pokhara",
};
const DELETED_DISCOVERY = {
  ...ACTIVE_DISCOVERY,
  id: "discovery-deleted",
  fid: 457,
};

const CONTACTS: ContactFixture[] = [
  contact({
    id: "no-answer-1",
    discovery: ACTIVE_DISCOVERY,
    contactedAt: new Date("2026-10-31T11:30:00.000Z"),
    contactNumber: "+977 9800000001",
    contactNumberKey: "9800000001",
    attemptState: NO_ANSWER_ATTEMPT_STATE,
    outcome: null,
    details: "Rang twice, no pickup",
    createdBy: { name: "Asha Rai" },
  }),
  contact({
    id: "no-answer-2",
    discovery: SECOND_DISCOVERY,
    contactedAt: new Date("2026-10-30T08:00:00.000Z"),
    contactNumber: null,
    contactNumberKey: null,
    attemptState: "no answer",
    outcome: null,
    details: null,
    createdBy: null,
  }),
  contact({
    id: "superseded-no-answer",
    discovery: SUPERSEDED_DISCOVERY,
    contactedAt: new Date("2026-10-30T14:54:00.000Z"),
    contactNumber: null,
    contactNumberKey: null,
    attemptState: "no answer",
    outcome: "not received",
    details: "Older unanswered call",
    createdBy: null,
  }),
  contact({
    id: "latest-reached",
    discovery: SUPERSEDED_DISCOVERY,
    contactedAt: new Date("2026-10-30T15:30:00.000Z"),
    contactNumber: null,
    contactNumberKey: null,
    attemptState: "Reached",
    outcome: "Interested",
    details: "Latest call reached the owner",
    createdBy: null,
  }),
  contact({
    id: "wrong-number-1",
    discovery: WRONG_NUMBER_DISCOVERY_1,
    contactedAt: new Date("2026-10-29T08:00:00.000Z"),
    contactNumber: "9800000003",
    contactNumberKey: "9800000003",
    attemptState: "Reached",
    outcome: WRONG_NUMBER_OUTCOME,
    details: "This belongs to another business",
    createdBy: { name: "Bikash Gurung" },
  }),
  contact({
    id: "wrong-number-2",
    discovery: WRONG_NUMBER_DISCOVERY_2,
    contactedAt: new Date("2026-10-28T08:00:00.000Z"),
    contactNumber: "9800000004",
    contactNumberKey: "9800000004",
    attemptState: "Reached",
    outcome: "wrong number",
    details: null,
    createdBy: null,
  }),
  contact({
    id: "superseded-wrong-number",
    discovery: SUPERSEDED_WRONG_NUMBER_DISCOVERY,
    contactedAt: new Date("2026-10-27T08:00:00.000Z"),
    contactNumber: "9800000006",
    contactNumberKey: "9800000006",
    attemptState: "Reached",
    outcome: WRONG_NUMBER_OUTCOME,
    details: "Old number",
    createdBy: null,
  }),
  contact({
    id: "latest-correct-number",
    discovery: SUPERSEDED_WRONG_NUMBER_DISCOVERY,
    contactedAt: new Date("2026-10-28T08:00:00.000Z"),
    contactNumber: "9800000007",
    contactNumberKey: "9800000007",
    attemptState: "Reached",
    outcome: "Interested",
    details: "Owner confirmed correct number",
    createdBy: null,
  }),
  contact({
    id: "deleted-no-answer",
    discovery: DELETED_DISCOVERY,
    contactedAt: new Date("2026-10-26T08:00:00.000Z"),
    contactNumber: "9800000002",
    contactNumberKey: "9800000002",
    attemptState: NO_ANSWER_ATTEMPT_STATE,
    outcome: null,
    details: null,
    createdBy: null,
  }),
];

function contact(
  value: Omit<ContactFixture, "createdAt" | "discoveryId"> & {
    createdAt?: Date;
  },
): ContactFixture {
  return {
    ...value,
    createdAt: value.createdAt ?? value.contactedAt,
    discoveryId: value.discovery.id,
  };
}

function actor(permissions: string[]): AuthUser {
  return {
    id: "actor-id",
    name: "Dashboard Tester",
    email: "dashboard@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "role-id", name: "TEST_ROLE" }],
    permissions,
  };
}

function database() {
  const queryCalls: Array<Record<string, unknown>> = [];
  const records = CONTACTS.map((row) => ({
    ...row,
    createdBy: row.createdBy ? { ...row.createdBy } : null,
    discovery: { ...row.discovery },
  }));
  const client = {
    discovery: {
      count: async () => 6,
      groupBy: async () => [],
    },
    contactLog: {
      findMany: async (arguments_: Record<string, unknown>) => {
        queryCalls.push(arguments_);
        const ordered = records
          .filter((row) => row.discovery.id !== DELETED_DISCOVERY.id)
          .sort((left, right) =>
            left.discoveryId.localeCompare(right.discoveryId) ||
            right.contactedAt.getTime() - left.contactedAt.getTime() ||
            right.createdAt.getTime() - left.createdAt.getTime() ||
            left.id.localeCompare(right.id),
          );
        const seen = new Set<string>();
        return ordered
          .filter((row) => {
            if (seen.has(row.discoveryId)) return false;
            seen.add(row.discoveryId);
            return true;
          })
          .sort((left, right) =>
            right.contactedAt.getTime() - left.contactedAt.getTime() ||
            left.id.localeCompare(right.id),
          );
      },
    },
  } as unknown as PrismaClient;
  return { client, queryCalls, records };
}

test("contact attempt metric keys require Discovery and Contact view permissions", async () => {
  assert.equal(isDashboardDrilldownKey("noAnswerAttempts"), true);
  assert.equal(isDashboardDrilldownKey("wrongNumberAttempts"), true);
  assert.equal(isDashboardDrilldownKey("attemptState"), false);
  assert.deepEqual(dashboardDrilldownPermissions("noAnswerAttempts"), [
    "DISCOVERY_VIEW",
    "CONTACT_VIEW",
  ]);

  const { client } = database();
  await assert.rejects(
    getDashboardDrilldown(client, actor(["DISCOVERY_VIEW"]), "noAnswerAttempts", 1),
    (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
});

test("No Answer card and drilldown classify each Discovery by its latest Contact Log", async () => {
  const { client, queryCalls } = database();
  const dashboard = await getDashboardData(
    client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW"]),
  );
  assert.equal(dashboard.contactSummary?.noAnswerAttempts, 2);
  queryCalls.length = 0;
  const data = await getDashboardDrilldown(
    client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW"]),
    "noAnswerAttempts",
    1,
  );

  assert.equal(data.kind, "contactAttempts");
  if (data.kind !== "contactAttempts") return;
  assert.equal(data.total, dashboard.contactSummary?.noAnswerAttempts);
  assert.equal(data.records.length, data.total);
  assert.deepEqual(queryCalls[0]?.where, { discovery: { deletedAt: null, status: { in: ["DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE"] } } });
  assert.deepEqual(queryCalls[0]?.distinct, ["discoveryId"]);
  assert.deepEqual(data.records[0], {
    id: "no-answer-1",
    contactedAt: "2026-10-31T11:30:00.000Z",
    contactNumber: "+977 9800000001",
    attemptState: NO_ANSWER_ATTEMPT_STATE,
    outcome: null,
    contactedByName: "Asha Rai",
    remarks: "Rang twice, no pickup",
    discovery: {
      id: ACTIVE_DISCOVERY.id,
      fid: ACTIVE_DISCOVERY.fid,
      propertyName: ACTIVE_DISCOVERY.propertyName,
      detail: ACTIVE_DISCOVERY.name,
    },
  });
  assert.equal(data.records.some(({ id }) => id === "superseded-no-answer"), false);
});

test("a No Answer Contact Log edited to Reached leaves the dashboard metric", async () => {
  const { client, records } = database();
  const permissions = ["DISCOVERY_VIEW", "CONTACT_VIEW"];
  const before = await getDashboardData(client, actor(permissions));
  assert.equal(before.contactSummary?.noAnswerAttempts, 2);

  const editedAttempt = records.find(({ id }) => id === "no-answer-1");
  assert.ok(editedAttempt);
  editedAttempt.attemptState = "Reached";

  const after = await getDashboardData(client, actor(permissions));
  const drilldown = await getDashboardDrilldown(
    client,
    actor(permissions),
    "noAnswerAttempts",
    1,
  );

  assert.equal(after.contactSummary?.noAnswerAttempts, 1);
  assert.equal(drilldown.kind, "contactAttempts");
  if (drilldown.kind !== "contactAttempts") return;
  assert.equal(drilldown.total, after.contactSummary?.noAnswerAttempts);
  assert.equal(drilldown.records.some(({ id }) => id === editedAttempt.id), false);
});

test("Wrong Number card and drilldown classify each Discovery by its latest Outcome", async () => {
  const { client, queryCalls } = database();
  const dashboard = await getDashboardData(
    client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW"]),
  );
  assert.equal(dashboard.contactSummary?.wrongNumberAttempts, 2);
  queryCalls.length = 0;
  const data = await getDashboardDrilldown(
    client,
    actor(["DISCOVERY_VIEW", "CONTACT_VIEW"]),
    "wrongNumberAttempts",
    1,
  );

  assert.equal(data.kind, "contactAttempts");
  if (data.kind !== "contactAttempts") return;
  assert.equal(data.total, dashboard.contactSummary?.wrongNumberAttempts);
  assert.equal(data.records.length, data.total);
  assert.deepEqual(queryCalls[0]?.where, { discovery: { deletedAt: null, status: { in: ["DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE"] } } });
  assert.deepEqual(queryCalls[0]?.distinct, ["discoveryId"]);
  assert.equal(data.records[0]?.attemptState, "Reached");
  assert.equal(data.records[0]?.outcome, WRONG_NUMBER_OUTCOME);
  assert.equal(data.records.some(({ id }) => id === "superseded-wrong-number"), false);
});

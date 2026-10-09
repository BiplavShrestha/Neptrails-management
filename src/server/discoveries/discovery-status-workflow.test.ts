import assert from "node:assert/strict";
import test from "node:test";

import { DiscoveryStatus, Prisma, type PrismaClient } from "@prisma/client";

import * as statusHistoryRoute from "@/app/api/discoveries/[id]/status-history/route";
import { POST as statusRoute } from "@/app/api/discoveries/[id]/status/route";
import {
  changeDiscoveryStatusRequestSchema,
} from "@/app/api/discoveries/workflow-request";
import { updateDiscoveryRequestSchema } from "@/app/api/discoveries/request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  changeDiscoveryStatus,
  DISCOVERY_STATUS_TRANSITIONS,
  getAllowedStatusTransitions,
  getDiscoveryStatusOptions,
  isStatusReasonRequired,
  listDiscoveryStatusHistory,
} from "./discovery-status-workflow";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000020";
const ACTOR_ID = "00000000-0000-4000-8000-000000000021";
const NOW = new Date("2026-10-06T11:00:00.000Z");

type HistoryRow = {
  id: string;
  discoveryId: string;
  previousStatus: DiscoveryStatus | null;
  newStatus: DiscoveryStatus;
  reason: string | null;
  changedById: string | null;
  changedAt: Date;
  contactLog?: null;
};

class FakeStatusDatabase {
  status: DiscoveryStatus = DiscoveryStatus.DISCOVERED;
  deleted = false;
  updatedById: string | null = null;
  actorPermissions = ["DISCOVERY_VIEW", "DISCOVERY_STATUS_CHANGE"];
  history: HistoryRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  failAudit = false;
  lastDiscoveryUpdateData: Record<string, unknown> | undefined;
  historyCreateInputs: Array<Record<string, unknown>> = [];
  transactionOptions: Record<string, unknown> | undefined;
  events: string[] = [];
  private locked = false;
  private waiters: Array<() => void> = [];
  readonly client: PrismaClient;

  constructor() {
    const base = {
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) => {
          this.events.push("read-status");
          return where.id === DISCOVERY_ID && !this.deleted
            ? { id: DISCOVERY_ID, status: this.status, propertyName: "Workflow Lodge", name: null, finalpointFid: null }
            : null;
        },
        update: async ({ data }: { data: { status: DiscoveryStatus; updatedById: string } }) => {
          this.events.push(`update:${data.status}`);
          this.lastDiscoveryUpdateData = structuredClone(data);
          this.status = data.status; this.updatedById = data.updatedById;
          return { id: DISCOVERY_ID };
        },
      },
      discoveryStatusHistory: {
        findMany: async () => {
          this.events.push("list-history");
          const ordered = [...this.history].sort((left, right) => right.changedAt.getTime() - left.changedAt.getTime() || right.id.localeCompare(left.id));
          return ordered.map((row) => this.enrich(row));
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          this.events.push("create-history");
          this.historyCreateInputs.push(structuredClone(data));
          const row: HistoryRow = {
            id: `history-${this.history.length + 1}`,
            discoveryId: data.discoveryId as string,
            previousStatus: data.previousStatus as DiscoveryStatus,
            newStatus: data.newStatus as DiscoveryStatus,
            reason: (data.reason as string | null) ?? null,
            changedById: data.changedById as string,
            changedAt: new Date(NOW.getTime() + this.history.length * 1000),
            contactLog: null,
          };
          this.history.push(row);
          return this.enrich(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          this.events.push("create-audit");
          if (this.failAudit) throw new Error("Simulated audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };

    this.client = {
      ...base,
      $transaction: async <T>(callback: (transaction: typeof base & { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number> }) => Promise<T>, options?: Record<string, unknown>) => {
        this.transactionOptions = options;
        let release: (() => void) | undefined;
        let snapshot: ReturnType<FakeStatusDatabase["snapshot"]> | undefined;
        const transaction = {
          ...base,
          $executeRaw: async (_query: TemplateStringsArray, ...values: unknown[]) => {
            release = await this.acquireLock();
            snapshot = this.snapshot();
            this.events.push(`lock:${String(values[0])}`);
            return 1;
          },
        };
        try { return await callback(transaction); }
        catch (error) { if (snapshot) this.restore(snapshot); throw error; }
        finally { release?.(); }
      },
    } as unknown as PrismaClient;
  }

  private enrich(row: HistoryRow) {
    return structuredClone({ id: row.id, previousStatus: row.previousStatus, newStatus: row.newStatus, reason: row.reason, changedAt: row.changedAt, changedBy: row.changedById ? { id: ACTOR_ID, name: "Workflow Manager" } : null });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Workflow Manager", email: "workflow@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-workflow", name: "WORKFLOW_MANAGER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }

  private snapshot() { return structuredClone({ status: this.status, updatedById: this.updatedById, history: this.history, audits: this.audits }); }
  private restore(snapshot: ReturnType<FakeStatusDatabase["snapshot"]>) { this.status = snapshot.status; this.updatedById = snapshot.updatedById; this.history = snapshot.history; this.audits = snapshot.audits; }

  private async acquireLock(): Promise<() => void> {
    if (this.locked) await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.locked = true;
    return () => {
      const next = this.waiters.shift();
      if (next) next(); else this.locked = false;
    };
  }
}

function actor(permissions = ["DISCOVERY_VIEW", "DISCOVERY_STATUS_CHANGE"]): AuthUser {
  return { id: ACTOR_ID, name: "Workflow Manager", email: "workflow@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("the centralized transition map exactly matches the approved workflow", () => {
  assert.deepEqual(DISCOVERY_STATUS_TRANSITIONS, {
    DISCOVERED: ["VERIFIED", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"], VERIFIED: ["PUBLISHED", "DISCOVERED", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"], PUBLISHED: ["CONTACTED", "FOLLOW_UP", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"], CONTACTED: ["FOLLOW_UP", "INTERESTED", "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED"], FOLLOW_UP: ["CONTACTED", "FOLLOW_UP", "INTERESTED", "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED"], INTERESTED: ["FOLLOW_UP", "OWNERSHIP_REQUESTED", "NOT_INTERESTED", "REMOVAL_REQUESTED"], OWNERSHIP_REQUESTED: ["OWNERSHIP_TAKEN", "INTERESTED", "FOLLOW_UP", "NOT_INTERESTED", "REMOVAL_REQUESTED"], OWNERSHIP_TAKEN: ["ONBOARDING", "FOLLOW_UP", "REMOVAL_REQUESTED"], ONBOARDING: ["LISTED", "FOLLOW_UP", "REMOVAL_REQUESTED"], LISTED: ["BOOKABLE", "ONBOARDING", "REMOVAL_REQUESTED"], BOOKABLE: ["LISTED", "REMOVAL_REQUESTED"], NOT_INTERESTED: ["CONTACTED", "FOLLOW_UP", "INTERESTED", "REMOVAL_REQUESTED"], UNREACHABLE: ["CONTACTED", "FOLLOW_UP", "REMOVAL_REQUESTED"], REMOVAL_REQUESTED: ["REMOVED", "CONTACTED", "INTERESTED", "OWNERSHIP_TAKEN", "ONBOARDING", "LISTED", "BOOKABLE"], REMOVED: ["DISCOVERED"], INVALID: ["DISCOVERED"], DUPLICATE: ["DISCOVERED"],
  });
});

test("status viewing and changing enforce dedicated permissions", async () => {
  const database = new FakeStatusDatabase();
  await expectAuthError(getDiscoveryStatusOptions(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED");
  await expectAuthError(listDiscoveryStatusHistory(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED");
  await expectAuthError(changeDiscoveryStatus(database.client, actor(["DISCOVERY_VIEW"]), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED }), "NOT_AUTHORIZED");
});

test("the complete primary forward path updates status, appends history, and audits", async () => {
  const database = new FakeStatusDatabase();
  const path = [DiscoveryStatus.VERIFIED, DiscoveryStatus.PUBLISHED, DiscoveryStatus.CONTACTED, DiscoveryStatus.INTERESTED, DiscoveryStatus.OWNERSHIP_REQUESTED, DiscoveryStatus.OWNERSHIP_TAKEN, DiscoveryStatus.ONBOARDING, DiscoveryStatus.LISTED, DiscoveryStatus.BOOKABLE];
  for (const targetStatus of path) await changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus });
  assert.equal(database.status, DiscoveryStatus.BOOKABLE); assert.equal(database.updatedById, ACTOR_ID);
  assert.equal(database.history.length, path.length); assert.equal(database.audits.length, path.length);
  assert.equal(database.history.every((row) => row.contactLog === null), true);
  assert.deepEqual(Object.keys(database.lastDiscoveryUpdateData!).sort(), ["status", "updatedById"]);
  assert.equal(database.historyCreateInputs.every((data) => !("contactLog" in data) && !("contactLogId" in data)), true);
  assert.equal(database.audits.every((audit) => audit.action === "DISCOVERY_STATUS_CHANGED"), true);
});

test("same-status changes and FOLLOW_UP repetition create no synthetic history", async () => {
  const database = new FakeStatusDatabase();
  await expectAuthError(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.DISCOVERED }), "STATUS_UNCHANGED");
  database.status = DiscoveryStatus.FOLLOW_UP;
  await assert.rejects(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.FOLLOW_UP }), (error: unknown) => error instanceof AuthError && error.code === "STATUS_UNCHANGED" && /Contact Log or Follow-Up Task/.test(error.message));
  assert.equal(database.history.length, 0); assert.equal(database.audits.length, 0);
});

test("invalid transitions are rejected without writes", async () => {
  const database = new FakeStatusDatabase();
  await expectAuthError(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.BOOKABLE }), "STATUS_TRANSITION_NOT_ALLOWED");
  assert.equal(database.status, DiscoveryStatus.DISCOVERED); assert.equal(database.history.length, 0);
});

test("exceptional, negative, recovery, and backward transitions require reasons", async () => {
  assert.equal(isStatusReasonRequired(DiscoveryStatus.DISCOVERED, DiscoveryStatus.INVALID), true);
  assert.equal(isStatusReasonRequired(DiscoveryStatus.VERIFIED, DiscoveryStatus.DISCOVERED), true);
  assert.equal(isStatusReasonRequired(DiscoveryStatus.LISTED, DiscoveryStatus.ONBOARDING), true);
  assert.equal(isStatusReasonRequired(DiscoveryStatus.REMOVED, DiscoveryStatus.DISCOVERED), true);
  assert.equal(isStatusReasonRequired(DiscoveryStatus.DISCOVERED, DiscoveryStatus.VERIFIED), false);
  const database = new FakeStatusDatabase();
  await expectAuthError(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.INVALID, reason: "   " }), "STATUS_REASON_REQUIRED");
  const result = await changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.INVALID, reason: " Incorrect source data " });
  assert.equal(result.history.reason, "Incorrect source data");
});

test("optional reasons are trimmed and attributed safely", async () => {
  const database = new FakeStatusDatabase();
  const result = await changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED, reason: " Field evidence checked " });
  assert.equal(result.history.previousStatus, DiscoveryStatus.DISCOVERED); assert.equal(result.history.newStatus, DiscoveryStatus.VERIFIED);
  assert.equal(result.history.reason, "Field evidence checked"); assert.deepEqual(result.history.changedBy, { id: ACTOR_ID, name: "Workflow Manager" });
  assert.equal((database.audits[0]!.metadata as { reasonPresent: boolean }).reasonPresent, true);
});

test("status, history, and audit roll back atomically on failure", async () => {
  const database = new FakeStatusDatabase(); database.failAudit = true;
  await assert.rejects(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED }), /Simulated audit failure/);
  assert.equal(database.status, DiscoveryStatus.DISCOVERED); assert.equal(database.history.length, 0); assert.equal(database.audits.length, 0);
});

test("status mutations recheck the actor after acquiring the workflow lock", async () => {
  const database = new FakeStatusDatabase(); database.actorPermissions = ["DISCOVERY_VIEW"];
  await expectAuthError(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED }), "NOT_AUTHORIZED");
  assert.match(database.events[0]!, /^lock:discovery-status:/);
  assert.equal(database.status, DiscoveryStatus.DISCOVERED); assert.equal(database.history.length, 0);
});

test("deleted Discoveries reject status options, history, and changes", async () => {
  const database = new FakeStatusDatabase(); database.deleted = true;
  await expectAuthError(getDiscoveryStatusOptions(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(listDiscoveryStatusHistory(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED }), "DISCOVERY_NOT_FOUND");
});

test("status history is append-only, newest-first, and projects safe changedBy fields", async () => {
  const database = new FakeStatusDatabase();
  await changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.VERIFIED });
  await changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.PUBLISHED });
  const history = await listDiscoveryStatusHistory(database.client, actor(), DISCOVERY_ID);
  assert.equal(history[0]!.newStatus, DiscoveryStatus.PUBLISHED); assert.equal(history[1]!.newStatus, DiscoveryStatus.VERIFIED);
  assert.deepEqual(Object.keys(history[0]!.changedBy!).sort(), ["id", "name"]);
  assert.equal("contactLog" in history[0]!, false);
  assert.equal("update" in statusHistoryRoute, false); assert.equal("DELETE" in statusHistoryRoute, false); assert.equal("PATCH" in statusHistoryRoute, false);
});

test("allowed options derive from the central map and omit meaningless FOLLOW_UP repetition", async () => {
  const database = new FakeStatusDatabase(); database.status = DiscoveryStatus.FOLLOW_UP;
  const expected = getAllowedStatusTransitions(DiscoveryStatus.FOLLOW_UP);
  const options = await getDiscoveryStatusOptions(database.client, actor(), DISCOVERY_ID);
  assert.deepEqual(options.allowedTransitions, expected);
  assert.equal(options.allowedTransitions.some(({ status }) => status === DiscoveryStatus.FOLLOW_UP), false);
});

test("per-Discovery locking prevents concurrent stale last-write-wins transitions", async () => {
  const database = new FakeStatusDatabase(); database.status = DiscoveryStatus.CONTACTED;
  const results = await Promise.allSettled([
    changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.INTERESTED }),
    changeDiscoveryStatus(database.client, actor(), DISCOVERY_ID, { targetStatus: DiscoveryStatus.UNREACHABLE, reason: "No response after repeated attempts" }),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(database.history.length, 1); assert.equal(database.audits.length, 1);
  assert.equal(database.transactionOptions?.isolationLevel, Prisma.TransactionIsolationLevel.ReadCommitted);
  assert.match(database.events[0]!, /^lock:discovery-status:/);
});

test("status API validation and generic Discovery PATCH preserve workflow boundaries", () => {
  assert.equal(changeDiscoveryStatusRequestSchema.safeParse({ status: "BOOKABLE" }).success, true);
  assert.equal(changeDiscoveryStatusRequestSchema.safeParse({ status: "UNKNOWN" }).success, false);
  assert.equal(changeDiscoveryStatusRequestSchema.safeParse({ status: "VERIFIED", ownerName: "Bypass" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ status: "VERIFIED" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerName: "Bypass" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerPhone: "Bypass" }).success, false);
});

test("status mutation route rejects cross-origin requests before authentication", async () => {
  const response = await statusRoute(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/status`, { method: "POST", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  assert.equal(response.status, 403);
});

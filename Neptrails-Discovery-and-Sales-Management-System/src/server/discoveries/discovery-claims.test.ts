import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryClaimStatus,
  DiscoveryStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import * as approveRoute from "@/app/api/discoveries/[id]/claims/[claimId]/approve/route";
import * as rejectRoute from "@/app/api/discoveries/[id]/claims/[claimId]/reject/route";
import * as claimsRoute from "@/app/api/discoveries/[id]/claims/route";
import {
  approveDiscoveryClaimRequestSchema,
  createDiscoveryClaimRequestSchema,
  rejectDiscoveryClaimRequestSchema,
} from "@/app/api/discoveries/review-request";
import { updateDiscoveryRequestSchema } from "@/app/api/discoveries/request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  approveDiscoveryClaim,
  createDiscoveryClaim,
  listDiscoveryClaims,
  rejectDiscoveryClaim,
} from "./discovery-claims";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000410";
const CLAIM_ID = "00000000-0000-4000-8000-000000000411";
const ACTOR_ID = "00000000-0000-4000-8000-000000000412";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const PERMISSIONS = [
  "CLAIM_VIEW",
  "CLAIM_CREATE",
  "CLAIM_APPROVE",
  "CLAIM_REJECT",
  "DISCOVERY_STATUS_CHANGE",
];

type ClaimRow = {
  id: string;
  discoveryId: string;
  requestedOwnerName: string;
  requestedOwnerPhone: string | null;
  requestedOwnerEmail: string | null;
  requestedOwnerRole: string | null;
  claimStatus: DiscoveryClaimStatus;
  requestNotes: string | null;
  requestedAt: Date;
  reviewedById: string | null;
  reviewedAt: Date | null;
  reviewNotes: string | null;
  rejectionReason: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type HistoryRow = {
  id: string;
  discoveryId: string;
  previousStatus: DiscoveryStatus;
  newStatus: DiscoveryStatus;
  reason: string | null;
  changedAt: Date;
  changedById: string;
};

class Mutex {
  private tail = Promise.resolve();
  async run<T>(callback: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prior = this.tail;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    await prior;
    try { return await callback(); } finally { release(); }
  }
}

class FakeClaimDatabase {
  deleted = false;
  status: DiscoveryStatus = DiscoveryStatus.VERIFICATION_CONTACT;
  ownerName: string | null = "Existing Owner";
  ownerPhone: string | null = "9800000000";
  actorPermissions = [...PERMISSIONS];
  claims: ClaimRow[] = [];
  history: HistoryRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  lockCount = 0;
  failAction: string | null = null;
  lastListArguments: Record<string, unknown> | undefined;
  lastTransactionOptions: Record<string, unknown> | undefined;
  readonly client: PrismaClient;
  private readonly mutex = new Mutex();

  constructor() {
    const transaction = {
      $executeRaw: async () => { this.lockCount += 1; return 1; },
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.deleted
            ? { id: DISCOVERY_ID, ownerName: this.ownerName, ownerPhone: this.ownerPhone, status: this.status, name: "Claim Discovery", propertyName: null, finalpointFid: null }
            : null,
        update: async ({ data }: { data: Record<string, unknown> }) => {
          if (data.status) this.status = data.status as DiscoveryStatus;
          if (Object.prototype.hasOwnProperty.call(data, "ownerName")) this.ownerName = data.ownerName as string | null;
          if (Object.prototype.hasOwnProperty.call(data, "ownerPhone")) this.ownerPhone = data.ownerPhone as string | null;
          return Object.prototype.hasOwnProperty.call(data, "ownerName")
            ? { ownerName: this.ownerName, ownerPhone: this.ownerPhone }
            : { id: DISCOVERY_ID };
        },
      },
      discoveryStatusHistory: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: HistoryRow = { id: `history-${this.history.length + 1}`, discoveryId: data.discoveryId as string, previousStatus: data.previousStatus as DiscoveryStatus, newStatus: data.newStatus as DiscoveryStatus, reason: (data.reason as string | null) ?? null, changedAt: NOW, changedById: data.changedById as string };
          this.history.push(row);
          return { ...structuredClone(row), changedBy: { id: ACTOR_ID, name: "Claim Reviewer" } };
        },
      },
      discoveryClaim: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.claims
            .filter(({ discoveryId }) => discoveryId === DISCOVERY_ID)
            .sort((left, right) => right.requestedAt.getTime() - left.requestedAt.getTime())
            .map((row) => this.enrich(row));
        },
        findFirst: async ({ where }: { where: { id?: string; discoveryId: string; claimStatus?: DiscoveryClaimStatus } }) => {
          const row = this.claims.find(({ id, discoveryId, claimStatus }) =>
            discoveryId === where.discoveryId &&
            (where.id === undefined || id === where.id) &&
            (where.claimStatus === undefined || claimStatus === where.claimStatus));
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: ClaimRow = {
            id: this.claims.length === 0 ? CLAIM_ID : `00000000-0000-4000-8000-${String(this.claims.length + 420).padStart(12, "0")}`,
            discoveryId: data.discoveryId as string,
            requestedOwnerName: data.requestedOwnerName as string,
            requestedOwnerPhone: (data.requestedOwnerPhone as string | null) ?? null,
            requestedOwnerEmail: (data.requestedOwnerEmail as string | null) ?? null,
            requestedOwnerRole: (data.requestedOwnerRole as string | null) ?? null,
            claimStatus: DiscoveryClaimStatus.PENDING,
            requestNotes: (data.requestNotes as string | null) ?? null,
            requestedAt: NOW,
            reviewedById: null,
            reviewedAt: null,
            reviewNotes: null,
            rejectionReason: null,
            createdById: data.createdById as string,
            createdAt: NOW,
            updatedAt: NOW,
          };
          this.claims.push(row); return this.enrich(row);
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = this.claims.find(({ id }) => id === where.id)!;
          Object.assign(row, data, { updatedAt: NOW }); return this.enrich(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (data.action === this.failAction) throw new Error(`Simulated ${String(data.action)} failure.`);
          this.audits.push(structuredClone(data)); return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>, options?: Record<string, unknown>) => this.mutex.run(async () => {
        this.lastTransactionOptions = options;
        const snapshot = structuredClone({ status: this.status, ownerName: this.ownerName, ownerPhone: this.ownerPhone, claims: this.claims, history: this.history, audits: this.audits });
        try { return await callback(transaction); }
        catch (error) { this.status = snapshot.status; this.ownerName = snapshot.ownerName; this.ownerPhone = snapshot.ownerPhone; this.claims = snapshot.claims; this.history = snapshot.history; this.audits = snapshot.audits; throw error; }
      }),
    } as unknown as PrismaClient;
  }

  addClaim(overrides: Partial<ClaimRow> = {}) {
    const row: ClaimRow = {
      id: CLAIM_ID, discoveryId: DISCOVERY_ID, requestedOwnerName: "Requested Owner", requestedOwnerPhone: "9811111111", requestedOwnerEmail: "owner@example.com", requestedOwnerRole: "Proprietor", claimStatus: DiscoveryClaimStatus.PENDING, requestNotes: "Private request notes", requestedAt: NOW, reviewedById: null, reviewedAt: null, reviewNotes: null, rejectionReason: null, createdById: ACTOR_ID, createdAt: NOW, updatedAt: NOW, ...overrides,
    };
    this.claims.push(row); return row;
  }

  private enrich(row: ClaimRow) {
    return structuredClone({ ...row, reviewedBy: row.reviewedById ? { id: ACTOR_ID, name: "Claim Reviewer" } : null, createdBy: row.createdById ? { id: ACTOR_ID, name: "Claim Reviewer" } : null });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Claim Reviewer", email: "reviewer@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-claim", name: "CLAIM_REVIEWER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }
}

function actor(permissions = [...PERMISSIONS]): AuthUser {
  return { id: ACTOR_ID, name: "Claim Reviewer", email: "reviewer@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("Claim operations enforce view, create, approve, and reject permissions", async (context) => {
  const database = new FakeClaimDatabase(); database.addClaim();
  await context.test("view", () => expectAuthError(listDiscoveryClaims(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED"));
  await context.test("create", () => expectAuthError(createDiscoveryClaim(database.client, actor(["CLAIM_VIEW"]), DISCOVERY_ID, { requestedOwnerName: "Owner" }), "NOT_AUTHORIZED"));
  await context.test("approve", () => expectAuthError(approveDiscoveryClaim(database.client, actor(["CLAIM_VIEW"]), DISCOVERY_ID, CLAIM_ID), "NOT_AUTHORIZED"));
  await context.test("reject", () => expectAuthError(rejectDiscoveryClaim(database.client, actor(["CLAIM_VIEW"]), DISCOVERY_ID, CLAIM_ID, { rejectionReason: "Insufficient evidence" }), "NOT_AUTHORIZED"));
});

test("Claim listing is scoped, newest-first, and returns safe creator/reviewer summaries", async () => {
  const database = new FakeClaimDatabase();
  database.addClaim({ id: "old", requestedAt: new Date("2026-10-01T10:00:00Z") });
  database.addClaim({ id: "new", requestedAt: new Date("2026-10-05T10:00:00Z") });
  const claims = await listDiscoveryClaims(database.client, actor(), DISCOVERY_ID);
  assert.deepEqual(claims.map(({ id }) => id), ["new", "old"]);
  assert.deepEqual(database.lastListArguments!.where, { discoveryId: DISCOVERY_ID });
  assert.deepEqual(claims[0]!.createdBy, { id: ACTOR_ID, name: "Claim Reviewer" });
});

test("Claim creation normalizes input, derives pending state/creator, and changes no owner or status", async () => {
  const database = new FakeClaimDatabase();
  const claim = await createDiscoveryClaim(database.client, actor(), DISCOVERY_ID, { requestedOwnerName: "  New Owner  ", requestedOwnerPhone: " 9811111111 ", requestedOwnerEmail: " OWNER@Example.COM ", requestedOwnerRole: " Proprietor ", requestNotes: " private request " });
  assert.equal(claim.requestedOwnerName, "New Owner"); assert.equal(claim.requestedOwnerEmail, "owner@example.com");
  assert.equal(claim.claimStatus, DiscoveryClaimStatus.PENDING); assert.equal(claim.createdById, ACTOR_ID);
  assert.deepEqual([database.ownerName, database.ownerPhone, database.status], ["Existing Owner", "9800000000", DiscoveryStatus.VERIFICATION_CONTACT]);
  assert.equal(database.audits[0]!.action, "DISCOVERY_CLAIM_CREATED");
  assert.equal(JSON.stringify(database.audits[0]).includes("private request"), false);
});

test("Claim validation rejects invalid email and protected workflow fields", async () => {
  const database = new FakeClaimDatabase();
  await expectAuthError(createDiscoveryClaim(database.client, actor(), DISCOVERY_ID, { requestedOwnerName: "Owner", requestedOwnerEmail: "not-an-email" }), "VALIDATION_ERROR");
  assert.equal(createDiscoveryClaimRequestSchema.safeParse({ requestedOwnerName: "Owner", requestedOwnerEmail: "bad" }).success, false);
  for (const field of ["claimStatus", "requestedAt", "reviewedById", "reviewedAt", "createdById"] as const) {
    assert.equal(createDiscoveryClaimRequestSchema.safeParse({ requestedOwnerName: "Owner", [field]: "value" }).success, false);
  }
});

test("pending-claim uniqueness is enforced under the per-Discovery lock", async () => {
  const database = new FakeClaimDatabase(); database.addClaim();
  await expectAuthError(createDiscoveryClaim(database.client, actor(), DISCOVERY_ID, { requestedOwnerName: "Second Owner" }), "PENDING_CLAIM_EXISTS");
  const concurrent = new FakeClaimDatabase();
  const results = await Promise.allSettled([
    createDiscoveryClaim(concurrent.client, actor(), DISCOVERY_ID, { requestedOwnerName: "Owner A" }),
    createDiscoveryClaim(concurrent.client, actor(), DISCOVERY_ID, { requestedOwnerName: "Owner B" }),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(concurrent.claims.length, 1); assert.equal(concurrent.lockCount, 4);
  assert.equal(concurrent.lastTransactionOptions?.isolationLevel, Prisma.TransactionIsolationLevel.ReadCommitted);
});

test("approval updates reviewer and owner but leaves status unchanged when transition is false", async () => {
  const database = new FakeClaimDatabase(); database.addClaim();
  const result = await approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { reviewNotes: "Reviewed manually", transitionToOwnershipTaken: false }, NOW);
  assert.equal(result.claim.claimStatus, DiscoveryClaimStatus.APPROVED);
  assert.equal(result.claim.reviewedById, ACTOR_ID); assert.equal(result.claim.reviewedAt?.toISOString(), NOW.toISOString());
  assert.deepEqual(result.owner, { ownerName: "Requested Owner", ownerPhone: "9811111111" });
  assert.equal(database.status, DiscoveryStatus.VERIFICATION_CONTACT); assert.equal(database.history.length, 0);
  assert.deepEqual(database.audits.map(({ action }) => action), ["DISCOVERY_CLAIM_APPROVED"]);
});

test("approval preserves the existing owner phone when the Claim has no phone", async () => {
  const database = new FakeClaimDatabase(); database.addClaim({ requestedOwnerPhone: null });
  await approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, {}, NOW);
  assert.equal(database.ownerName, "Requested Owner"); assert.equal(database.ownerPhone, "9800000000");
});

test("approval optionally performs the centralized Phase 1 to Ownership Claim transition", async () => {
  const database = new FakeClaimDatabase(); database.status = DiscoveryStatus.VERIFICATION_CONTACT; database.addClaim();
  const result = await approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { transitionToOwnershipTaken: true }, NOW);
  assert.equal(result.claim.claimStatus, DiscoveryClaimStatus.APPROVED);
  assert.equal(result.statusTransition?.status, DiscoveryStatus.OWNERSHIP_CLAIM);
  assert.equal(database.status, DiscoveryStatus.OWNERSHIP_CLAIM);
  assert.equal(database.history[0]!.previousStatus, DiscoveryStatus.VERIFICATION_CONTACT);
  assert.equal(database.history[0]!.newStatus, DiscoveryStatus.OWNERSHIP_CLAIM);
  assert.deepEqual(database.audits.map(({ action }) => action), ["DISCOVERY_STATUS_CHANGED", "DISCOVERY_CLAIM_APPROVED"]);
});

test("invalid status transition rolls back Claim approval and owner updates", async () => {
  const database = new FakeClaimDatabase(); database.status = DiscoveryStatus.REMOVED; database.addClaim();
  await expectAuthError(approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { transitionToOwnershipTaken: true }, NOW), "CLAIM_STATUS_TRANSITION_NOT_ALLOWED");
  assert.equal(database.claims[0]!.claimStatus, DiscoveryClaimStatus.PENDING);
  assert.deepEqual([database.ownerName, database.ownerPhone, database.status], ["Existing Owner", "9800000000", DiscoveryStatus.REMOVED]);
  assert.equal(database.history.length, 0); assert.equal(database.audits.length, 0);
});

test("a late Claim-audit failure rolls back owner, status, history, and review together", async () => {
  const database = new FakeClaimDatabase(); database.status = DiscoveryStatus.VERIFICATION_CONTACT; database.addClaim(); database.failAction = "DISCOVERY_CLAIM_APPROVED";
  await assert.rejects(approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { transitionToOwnershipTaken: true }, NOW), /Simulated DISCOVERY_CLAIM_APPROVED failure/);
  assert.equal(database.claims[0]!.claimStatus, DiscoveryClaimStatus.PENDING);
  assert.deepEqual([database.ownerName, database.ownerPhone, database.status], ["Existing Owner", "9800000000", DiscoveryStatus.VERIFICATION_CONTACT]);
  assert.equal(database.history.length, 0); assert.equal(database.audits.length, 0);
});

test("rejection requires a reason and preserves owner fields and Discovery status", async () => {
  const database = new FakeClaimDatabase(); database.addClaim();
  await expectAuthError(rejectDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { rejectionReason: "   " }, NOW), "CLAIM_REJECTION_REASON_REQUIRED");
  const rejected = await rejectDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID, { rejectionReason: " Insufficient evidence ", reviewNotes: "Checked source" }, NOW);
  assert.equal(rejected.claimStatus, DiscoveryClaimStatus.REJECTED); assert.equal(rejected.rejectionReason, "Insufficient evidence");
  assert.equal(rejected.reviewedById, ACTOR_ID); assert.equal(rejected.reviewedAt?.toISOString(), NOW.toISOString());
  assert.deepEqual([database.ownerName, database.ownerPhone, database.status], ["Existing Owner", "9800000000", DiscoveryStatus.VERIFICATION_CONTACT]);
  assert.equal(database.audits[0]!.action, "DISCOVERY_CLAIM_REJECTED");
  assert.equal(JSON.stringify(database.audits[0]).includes("Insufficient evidence"), false);
});

test("review is immutable after processing and approve/reject races have one winner", async () => {
  const stale = new FakeClaimDatabase(); stale.addClaim({ claimStatus: DiscoveryClaimStatus.APPROVED, reviewedAt: NOW, reviewedById: ACTOR_ID });
  await expectAuthError(approveDiscoveryClaim(stale.client, actor(), DISCOVERY_ID, CLAIM_ID), "CLAIM_NOT_PENDING");
  await expectAuthError(rejectDiscoveryClaim(stale.client, actor(), DISCOVERY_ID, CLAIM_ID, { rejectionReason: "No" }), "CLAIM_NOT_PENDING");

  const concurrent = new FakeClaimDatabase(); concurrent.addClaim();
  const results = await Promise.allSettled([
    approveDiscoveryClaim(concurrent.client, actor(), DISCOVERY_ID, CLAIM_ID, {}, NOW),
    rejectDiscoveryClaim(concurrent.client, actor(), DISCOVERY_ID, CLAIM_ID, { rejectionReason: "Rejected" }, NOW),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(concurrent.audits.length, 1);
});

test("deleted Discoveries reject Claim list, creation, and review", async () => {
  const database = new FakeClaimDatabase(); database.addClaim(); database.deleted = true;
  await expectAuthError(listDiscoveryClaims(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(createDiscoveryClaim(database.client, actor(), DISCOVERY_ID, { requestedOwnerName: "Owner" }), "DISCOVERY_NOT_FOUND");
  await expectAuthError(approveDiscoveryClaim(database.client, actor(), DISCOVERY_ID, CLAIM_ID), "DISCOVERY_NOT_FOUND");
});

test("Claim schemas and generic Discovery edit preserve workflow boundaries", () => {
  assert.equal(approveDiscoveryClaimRequestSchema.safeParse({ transitionToOwnershipTaken: true }).success, true);
  assert.equal(approveDiscoveryClaimRequestSchema.safeParse({ claimStatus: "APPROVED" }).success, false);
  assert.equal(rejectDiscoveryClaimRequestSchema.safeParse({ rejectionReason: "Reason" }).success, true);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerName: "Bypass" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerPhone: "Bypass" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ status: "OWNERSHIP_TAKEN" }).success, false);
});

test("Claim mutation routes enforce origin and expose no delete/cancel handlers", async () => {
  assert.equal("DELETE" in claimsRoute, false); assert.equal("DELETE" in approveRoute, false); assert.equal("DELETE" in rejectRoute, false);
  const request = (path: string) => new Request(`http://localhost:3000${path}`, { method: "POST", headers: { origin: "https://attacker.example" } });
  const create = await claimsRoute.POST(request(`/api/discoveries/${DISCOVERY_ID}/claims`), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  const context = { params: Promise.resolve({ id: DISCOVERY_ID, claimId: CLAIM_ID }) };
  const approve = await approveRoute.POST(request(`/api/discoveries/${DISCOVERY_ID}/claims/${CLAIM_ID}/approve`), context);
  const reject = await rejectRoute.POST(request(`/api/discoveries/${DISCOVERY_ID}/claims/${CLAIM_ID}/reject`), context);
  assert.deepEqual([create.status, approve.status, reject.status], [403, 403, 403]);
});

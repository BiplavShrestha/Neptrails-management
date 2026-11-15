import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryStatus,
  VerificationResult,
  type PrismaClient,
} from "@prisma/client";

import * as verificationDetailRoute from "@/app/api/discoveries/[id]/verifications/[verificationId]/route";
import * as verificationsRoute from "@/app/api/discoveries/[id]/verifications/route";
import {
  createDiscoveryVerificationRequestSchema,
  updateDiscoveryVerificationRequestSchema,
} from "@/app/api/discoveries/review-request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscoveryVerification,
  listDiscoveryVerifications,
  updateDiscoveryVerification,
} from "./discovery-verifications";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000310";
const VERIFICATION_ID = "00000000-0000-4000-8000-000000000311";
const ACTOR_ID = "00000000-0000-4000-8000-000000000312";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const PERMISSIONS = ["VERIFICATION_VIEW", "VERIFICATION_CREATE", "VERIFICATION_EDIT"];

type VerificationRow = {
  id: string;
  discoveryId: string;
  verificationType: string;
  result: VerificationResult;
  notes: string | null;
  verifiedById: string | null;
  verifiedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

class FakeVerificationDatabase {
  deleted = false;
  discoveryStatus: DiscoveryStatus = DiscoveryStatus.DISCOVERED;
  actorPermissions = [...PERMISSIONS];
  verifications: VerificationRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  failAudit = false;
  lastListArguments: Record<string, unknown> | undefined;
  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => this.actorRecord() },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.deleted ? { id: DISCOVERY_ID } : null,
      },
      discoveryVerification: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.verifications
            .filter(({ discoveryId }) => discoveryId === DISCOVERY_ID)
            .sort((left, right) => right.verifiedAt.getTime() - left.verifiedAt.getTime())
            .map((row) => this.enrich(row));
        },
        findFirst: async ({ where }: { where: { id: string; discoveryId: string } }) => {
          const row = this.verifications.find(({ id, discoveryId }) => id === where.id && discoveryId === where.discoveryId);
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: VerificationRow = {
            id: `verification-${this.verifications.length + 1}`,
            discoveryId: data.discoveryId as string,
            verificationType: data.verificationType as string,
            result: data.result as VerificationResult,
            notes: (data.notes as string | null) ?? null,
            verifiedById: data.verifiedById as string,
            verifiedAt: data.verifiedAt as Date,
            createdAt: NOW,
            updatedAt: NOW,
          };
          this.verifications.push(row);
          return this.enrich(row);
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = this.verifications.find(({ id }) => id === where.id)!;
          Object.assign(row, data, { updatedAt: NOW });
          return this.enrich(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (this.failAudit) throw new Error("Simulated Verification audit failure.");
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };
    this.client = {
      ...transaction,
      $transaction: async <T>(callback: (tx: typeof transaction) => Promise<T>) => {
        const snapshot = structuredClone({ verifications: this.verifications, audits: this.audits });
        try { return await callback(transaction); }
        catch (error) { this.verifications = snapshot.verifications; this.audits = snapshot.audits; throw error; }
      },
    } as unknown as PrismaClient;
  }

  addVerification(overrides: Partial<VerificationRow> = {}) {
    const row: VerificationRow = {
      id: VERIFICATION_ID,
      discoveryId: DISCOVERY_ID,
      verificationType: "Phone Ownership Check",
      result: VerificationResult.NEEDS_REVIEW,
      notes: "Private verification notes",
      verifiedById: ACTOR_ID,
      verifiedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    };
    this.verifications.push(row); return row;
  }

  private enrich(row: VerificationRow) {
    return structuredClone({ ...row, verifiedBy: row.verifiedById ? { id: ACTOR_ID, name: "Verifier" } : null });
  }

  private actorRecord() {
    return { id: ACTOR_ID, name: "Verifier", email: "verifier@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role-verifier", name: "VERIFIER", isActive: true, rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })) } }] };
  }
}

function actor(permissions = [...PERMISSIONS]): AuthUser {
  return { id: ACTOR_ID, name: "Verifier", email: "verifier@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code);
}

test("Verification operations enforce view, create, and edit permissions", async (context) => {
  const database = new FakeVerificationDatabase(); database.addVerification();
  await context.test("view", () => expectAuthError(listDiscoveryVerifications(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED"));
  await context.test("create", () => expectAuthError(createDiscoveryVerification(database.client, actor(["VERIFICATION_VIEW"]), DISCOVERY_ID, { verificationType: "Check", result: VerificationResult.VERIFIED }), "NOT_AUTHORIZED"));
  await context.test("edit", () => expectAuthError(updateDiscoveryVerification(database.client, actor(["VERIFICATION_VIEW"]), DISCOVERY_ID, VERIFICATION_ID, { result: VerificationResult.FAILED }), "NOT_AUTHORIZED"));
});

test("Verification list is Discovery-scoped, newest-first, and safely attributed", async () => {
  const database = new FakeVerificationDatabase();
  database.addVerification({ id: "old", verifiedAt: new Date("2026-10-01T10:00:00Z") });
  database.addVerification({ id: "new", verifiedAt: new Date("2026-10-05T10:00:00Z") });
  const rows = await listDiscoveryVerifications(database.client, actor(), DISCOVERY_ID);
  assert.deepEqual(rows.map(({ id }) => id), ["new", "old"]);
  assert.deepEqual(database.lastListArguments!.where, { discoveryId: DISCOVERY_ID });
  assert.deepEqual(database.lastListArguments!.orderBy, [{ verifiedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(rows[0]!.verifiedBy, { id: ACTOR_ID, name: "Verifier" });
});

test("all approved Verification results create attributed records without status changes", async () => {
  const database = new FakeVerificationDatabase();
  for (const result of [VerificationResult.VERIFIED, VerificationResult.FAILED, VerificationResult.NEEDS_REVIEW]) {
    const row = await createDiscoveryVerification(database.client, actor(), DISCOVERY_ID, { verificationType: ` ${result} check `, result, notes: " private notes " }, NOW);
    assert.equal(row.result, result); assert.equal(row.verifiedBy?.id, ACTOR_ID);
  }
  assert.equal(database.discoveryStatus, DiscoveryStatus.DISCOVERED);
  assert.equal(database.audits.length, 3);
  assert.equal(database.audits.every(({ action }) => action === "DISCOVERY_VERIFICATION_CREATED"), true);
  assert.equal(JSON.stringify(database.audits).includes("private notes"), false);
});

test("Verification edit corrects approved fields and preserves attribution", async () => {
  const database = new FakeVerificationDatabase(); database.addVerification();
  const row = await updateDiscoveryVerification(database.client, actor(), DISCOVERY_ID, VERIFICATION_ID, { verificationType: " Field Visit ", result: VerificationResult.VERIFIED, verifiedAt: "2026-10-06T11:00:00.000Z", notes: "corrected private note" });
  assert.equal(row.verificationType, "Field Visit"); assert.equal(row.result, VerificationResult.VERIFIED);
  assert.equal(database.verifications[0]!.verifiedById, ACTOR_ID);
  assert.equal(database.audits[0]!.action, "DISCOVERY_VERIFICATION_UPDATED");
  assert.equal(JSON.stringify(database.audits[0]).includes("corrected private note"), false);
});

test("Verification request schemas reject protected fields", () => {
  for (const field of ["discoveryId", "verifiedById", "createdAt"] as const) {
    assert.equal(createDiscoveryVerificationRequestSchema.safeParse({ verificationType: "Check", result: "VERIFIED", [field]: "value" }).success, false);
    assert.equal(updateDiscoveryVerificationRequestSchema.safeParse({ result: "VERIFIED", [field]: "value" }).success, false);
  }
  assert.equal(createDiscoveryVerificationRequestSchema.safeParse({ verificationType: "Check", result: "UNKNOWN" }).success, false);
});

test("Verification and audit writes roll back atomically", async () => {
  const database = new FakeVerificationDatabase(); database.failAudit = true;
  await assert.rejects(createDiscoveryVerification(database.client, actor(), DISCOVERY_ID, { verificationType: "Check", result: VerificationResult.VERIFIED }), /Simulated Verification audit failure/);
  assert.equal(database.verifications.length, 0); assert.equal(database.audits.length, 0);
});

test("deleted Discoveries reject Verification operations", async () => {
  const database = new FakeVerificationDatabase(); database.addVerification(); database.deleted = true;
  await expectAuthError(listDiscoveryVerifications(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(createDiscoveryVerification(database.client, actor(), DISCOVERY_ID, { verificationType: "Check", result: VerificationResult.VERIFIED }), "DISCOVERY_NOT_FOUND");
  await expectAuthError(updateDiscoveryVerification(database.client, actor(), DISCOVERY_ID, VERIFICATION_ID, { result: VerificationResult.FAILED }), "DISCOVERY_NOT_FOUND");
});

test("Verification mutation routes enforce origin and expose no delete handler", async () => {
  assert.equal("DELETE" in verificationsRoute, false); assert.equal("DELETE" in verificationDetailRoute, false);
  const post = await verificationsRoute.POST(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/verifications`, { method: "POST", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  const patch = await verificationDetailRoute.PATCH(new Request(`http://localhost:3000/api/discoveries/${DISCOVERY_ID}/verifications/${VERIFICATION_ID}`, { method: "PATCH", headers: { origin: "https://attacker.example" } }), { params: Promise.resolve({ id: DISCOVERY_ID, verificationId: VERIFICATION_ID }) });
  assert.equal(post.status, 403); assert.equal(patch.status, 403);
});

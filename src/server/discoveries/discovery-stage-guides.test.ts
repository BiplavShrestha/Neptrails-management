import { ACTIVE_DISCOVERY_STATUSES, LEGACY_DISCOVERY_STATUSES } from "@/lib/discovery-workflow";
import assert from "node:assert/strict";
import test from "node:test";
import { DiscoveryStatus, Prisma, type PrismaClient } from "@prisma/client";
import { GET, POST } from "@/app/api/discovery-stage-guides/[status]/route";
import { readStageGuideBody } from "@/app/api/discovery-stage-guides/request";
import { defaultStageQuestions, STAGE_QUESTIONS, stageGuideCommandSchema } from "@/lib/discovery-stage-guide";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { changeStageGuide, getStageGuide } from "./discovery-stage-guides";

const NOW = new Date("2026-10-14T09:00:00.000Z");
const actor = (permissions = ["DISCOVERY_VIEW", "DISCOVERY_EDIT"]): AuthUser => ({ id: "actor", name: "Guide editor", email: "editor@example.com", phone: null, isActive: true, mustChangePassword: false, permissions, roles: [] });
type Row = { status: DiscoveryStatus; version: number; questions: Prisma.JsonValue };
class Database {
  rows = new Map<string, Row>();
  audits: Array<Record<string, unknown>> = [];
  permissions = actor().permissions;
  active = true;
  forced = false;
  failAudit = false;
  locks: unknown[][] = [];
  options: unknown;
  private queue = Promise.resolve();
  readonly client: PrismaClient;
  constructor() {
    const db = {
      discoveryStageGuide: {
        findUnique: async ({ where }: { where: { status: string } }) => structuredClone(this.rows.get(where.status) ?? null),
        upsert: async ({ where, create, update }: { where: { status: DiscoveryStatus }; create: Row; update: { questions: Prisma.JsonValue } }) => {
          const old = this.rows.get(where.status);
          const row = old ? { ...old, questions: update.questions, version: old.version + 1 } : create;
          this.rows.set(where.status, structuredClone(row)); return row;
        },
      },
      user: { findUnique: async ({ where }: { where: { id: string } }) => ({ ...actor(), id: where.id, isActive: this.active, mustChangePassword: this.forced, userRoles: [{ role: { id: "role", name: "CUSTOM", isActive: true, rolePermissions: this.permissions.map((key) => ({ permission: { key } })) } }] }) },
      auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { if (this.failAudit) throw Error("Audit unavailable"); this.audits.push(data); return data; } },
    };
    this.client = { ...db, $transaction: async <T>(fn: (tx: unknown) => Promise<T>, options: unknown) => {
      this.options = options;
      const previous = this.queue;
      let release!: () => void;
      this.queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const snapshot = structuredClone({ rows: this.rows, audits: this.audits });
      try { return await fn({ ...db, $executeRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => { this.locks.push(values); return 1; } }); }
      catch (error) { this.rows = snapshot.rows; this.audits = snapshot.audits; throw error; }
      finally { release(); }
    } } as unknown as PrismaClient;
  }
}
function rejects(promise: Promise<unknown>, code: AuthError["code"]) { return assert.rejects(promise, (error: unknown) => error instanceof AuthError && error.code === code); }

test("current statuses have stage-specific defaults and legacy statuses have no guide", async () => {
  const legacyStatuses = [...LEGACY_DISCOVERY_STATUSES];
  const currentStatuses = [...ACTIVE_DISCOVERY_STATUSES];
  assert.deepEqual(Object.keys(STAGE_QUESTIONS).sort(), currentStatuses.sort());
  const db = new Database();
  for (const stage of currentStatuses) {
    const guide = await getStageGuide(db.client, actor(), stage, NOW);
    assert.equal(guide.version, 0); assert.ok(guide.questions.length > 0);
    assert.deepEqual(guide.questions, defaultStageQuestions(stage));
  }
  for (const stage of legacyStatuses) {
    const guide = await getStageGuide(db.client, actor(), stage, NOW);
    assert.equal(guide.version, 0); assert.equal(guide.canEdit, false);
    assert.deepEqual(guide.questions, []); assert.deepEqual(defaultStageQuestions(stage), []);
  }
  assert.equal(db.rows.size, 0); assert.equal(db.audits.length, 0);
});

test("read and write enforce exact permissions, active account and forced-password policy", async () => {
  const db = new Database(); const command = { action: "add", text: "Ready?", expectedVersion: 0 };
  await rejects(getStageGuide(db.client, actor([]), "DISCOVERED"), "NOT_AUTHORIZED");
  await rejects(changeStageGuide(db.client, actor(["DISCOVERY_VIEW"]), "DISCOVERED", command), "NOT_AUTHORIZED");
  await rejects(changeStageGuide(db.client, { ...actor([]), roles: [{ id: "role", name: "SUPER_ADMIN" }] }, "DISCOVERED", command), "NOT_AUTHORIZED");
  await rejects(getStageGuide(db.client, { ...actor(), isActive: false }, "DISCOVERED"), "NOT_AUTHENTICATED");
  await rejects(getStageGuide(db.client, { ...actor(), mustChangePassword: true }, "DISCOVERED"), "PASSWORD_CHANGE_REQUIRED");
  db.permissions = ["DISCOVERY_VIEW"];
  await rejects(changeStageGuide(db.client, actor(), "DISCOVERED", command), "NOT_AUTHORIZED");
  assert.equal(db.rows.size, 0);
});

test("add and edit are global per stage, isolated from other stages, and audit changes", async () => {
  const db = new Database();
  const added = await changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "add", text: "  Who should we call?  ", expectedVersion: 0 }, NOW);
  const q = added.questions.at(-1)!;
  assert.equal(q.text, "Who should we call?");
  await changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "edit", id: q.id, text: "When should we call?", expectedVersion: 1 }, NOW);
  assert.equal((await getStageGuide(db.client, { ...actor(), id: "other-hotel-viewer" }, "VERIFICATION_CONTACT")).questions.at(-1)!.text, "When should we call?");
  assert.equal((await getStageGuide(db.client, actor(), "OWNERSHIP_CLAIM")).version, 0);
  assert.deepEqual(db.audits.map((a) => a.action), ["DISCOVERY_STAGE_QUESTION_ADDED", "DISCOVERY_STAGE_QUESTION_UPDATED"]);
  assert.deepEqual(db.locks[0], ["discovery-stage-guide:VERIFICATION_CONTACT"]);
  assert.equal((db.options as { isolationLevel: string }).isolationLevel, "ReadCommitted");
});

test("deleted questions stay stored, disappear for all viewers, support Undo and restore in original order", async () => {
  const db = new Database(); const id = defaultStageQuestions("VERIFICATION_CONTACT")[1].id;
  const deleted = await changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "delete", id, expectedVersion: 0 }, NOW);
  assert.ok(!deleted.questions.some((q) => q.id === id));
  assert.equal(deleted.deletedQuestions[0].canRestore, true);
  const stored = db.rows.get("VERIFICATION_CONTACT")!.questions as Array<{ id: string; deletion: unknown }>;
  assert.ok(stored.find((q) => q.id === id)?.deletion);
  assert.equal((await getStageGuide(db.client, actor(["DISCOVERY_VIEW"]), "VERIFICATION_CONTACT", NOW)).deletedQuestions.length, 0);
  const restored = await changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "restore", id, expectedVersion: 1 }, new Date(NOW.getTime() + 9_999));
  assert.deepEqual(restored.questions, defaultStageQuestions("VERIFICATION_CONTACT"));
});

test("Undo owner, 10-second boundary and 30-day recovery are enforced server-side", async () => {
  const db = new Database(); const id = defaultStageQuestions("DISCOVERED")[0].id;
  await changeStageGuide(db.client, actor(), "DISCOVERED", { action: "delete", id, expectedVersion: 0 }, NOW);
  // Another editor cannot use the original actor's Undo.
  const otherDb = new Database(); otherDb.rows = structuredClone(db.rows);
  await rejects(changeStageGuide(otherDb.client, { ...actor(), id: "other" }, "DISCOVERED", { action: "restore", id, expectedVersion: 1 }, NOW), "RESTORE_NOT_ALLOWED");
  const command = { action: "restore", id, expectedVersion: 1 };
  await rejects(changeStageGuide(db.client, actor(), "DISCOVERED", command, new Date(NOW.getTime() + 10_000)), "RESTORE_NOT_ALLOWED");
  db.permissions.push("DELETED_ITEMS_RESTORE");
  await rejects(changeStageGuide(db.client, actor(), "DISCOVERED", command, new Date(NOW.getTime() + 30 * 86_400_000)), "RECOVERY_WINDOW_EXPIRED");
  await changeStageGuide(db.client, actor(), "DISCOVERED", command, new Date(NOW.getTime() + 86_400_000));
});

test("an intentionally empty guide stays empty rather than restoring default questions", async () => {
  const db = new Database(); let version = 0;
  for (const q of defaultStageQuestions("INVALID")) await changeStageGuide(db.client, actor(), "INVALID", { action: "delete", id: q.id, expectedVersion: version++ }, NOW);
  assert.deepEqual((await getStageGuide(db.client, actor(), "INVALID", NOW)).questions, []);
});

test("concurrent edits with the same version cannot overwrite each other", async () => {
  const db = new Database();
  const results = await Promise.allSettled(["First?", "Second?"].map((text) => changeStageGuide(db.client, actor(), "DISCOVERED", { action: "add", text, expectedVersion: 0 }, NOW)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal(rejected.reason.code, "STAGE_GUIDE_CHANGED"); assert.equal(db.audits.length, 1);
});

test("audit failure rolls back the entire guide mutation", async () => {
  const db = new Database(); db.failAudit = true;
  await assert.rejects(changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "add", text: "Ready?", expectedVersion: 0 }));
  assert.equal(db.rows.size, 0); assert.equal(db.audits.length, 0);
});

test("unknown stages, fields, commands, long or empty text, stale versions and absent IDs are rejected", async () => {
  const db = new Database();
  await rejects(getStageGuide(db.client, actor(), "CONTACTED; DROP TABLE"), "VALIDATION_ERROR");
  for (const input of [null, { action: "add", text: " ", expectedVersion: 0 }, { action: "add", text: "x".repeat(1001), expectedVersion: 0 }, { action: "add", text: "Ready?", expectedVersion: -1 }, { action: "add", text: "Ready?", expectedVersion: 0, answers: [] }, { action: "sql", expectedVersion: 0 }]) {
    assert.equal(stageGuideCommandSchema.safeParse(input).success, false);
    await rejects(changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", input), "VALIDATION_ERROR");
  }
  await rejects(changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "edit", id: "missing", text: "Ready?", expectedVersion: 0 }), "STAGE_QUESTION_NOT_FOUND");
});

test("50-question limit and bounded JSON body prevent oversized requests", async () => {
  const db = new Database(); db.rows.set("VERIFICATION_CONTACT", { status: "VERIFICATION_CONTACT", version: 1, questions: Array.from({ length: 50 }, (_, i) => ({ id: `q${i}`, text: "Question?", deletion: null })) });
  await rejects(changeStageGuide(db.client, actor(), "VERIFICATION_CONTACT", { action: "add", text: "One more?", expectedVersion: 1 }), "VALIDATION_ERROR");
  await rejects(readStageGuideBody(new Request("http://localhost", { method: "POST", body: "x".repeat(16_385) })), "VALIDATION_ERROR");
  assert.equal(await readStageGuideBody(new Request("http://localhost", { method: "POST", body: "invalid" })), null);
});

test("API rejects missing sessions and invalid origins before touching the database", async () => {
  const context = { params: Promise.resolve({ status: "DISCOVERED" }) };
  const response = await GET(new Request("http://localhost/api/discovery-stage-guides/DISCOVERED"), context);
  assert.equal(response.status, 401); assert.equal(response.headers.get("cache-control"), "no-store");
  for (const origin of [undefined, "https://attacker.example", "null"]) {
    const response = await POST(new Request("http://localhost/api/discovery-stage-guides/DISCOVERED", { method: "POST", headers: origin ? { origin } : {} }), context);
    assert.equal(response.status, 403);
  }
});

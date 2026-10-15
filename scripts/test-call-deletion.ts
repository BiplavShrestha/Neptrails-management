import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "../src/server/auth/types";
import { getEffectiveUser } from "../src/server/auth/permissions";
import { readCallAudio } from "../src/server/calls/audio-storage";
import { applyCallExtraction, getCall, listCalls, saveExtraction, saveTranscript, undoCallChanges } from "../src/server/calls/contact-calls";
import { transcribeCall } from "../src/server/calls/transcribe-call";
import { listDeletedItems, restoreDeletedItem, softDeleteEntity } from "../src/server/deletion/recoverable-deletion";
import * as route from "../src/app/api/discoveries/[id]/calls/[[...path]]/route";
import * as restoreRoute from "../src/app/api/deleted-items/[id]/restore/route";

// Runs only inside test-contact-calls.ts's generated schema and temporary audio root.
export async function testCallDeletion(db: PrismaClient, actor: AuthUser, discoveryId: string, otherId: string, callId: string, roleId: string,
  headers: Record<string, string>, base: string, sql: (query: string) => Promise<void>) {
  const before = await db.contactCall.findUniqueOrThrow({ where: { id: callId } });
  const discoveryBefore = await db.discovery.findUniqueOrThrow({ where: { id: discoveryId } });
  const audioBefore = await readCallAudio(before.storageKey);
  const historyBefore = await getCall(db, actor, discoveryId, callId);
  const context = (...path: string[]) => ({ params: Promise.resolve({ id: discoveryId, path }) });
  const target = { entityType: "ContactCall" as const, entityId: callId, discoveryId };
  const request = (confirmed: boolean, extraHeaders = headers) => new Request(`${base}/api/discoveries/${discoveryId}/calls/${callId}`, {
    method: "DELETE", headers: { ...extraHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ confirmed }),
  });
  assert.equal((await route.DELETE(request(true, { origin: new URL(base).origin }), context(callId))).status, 401);
  assert.equal((await route.DELETE(request(true, { ...headers, origin: "https://invalid.example" }), context(callId))).status, 403);
  assert.equal((await route.DELETE(request(false), context(callId))).status, 400);
  assert.equal((await route.DELETE(request(true), context())).status, 404);
  assert.equal((await route.DELETE(request(true), { params: Promise.resolve({ id: otherId, path: [callId] }) })).status, 404);
  await assert.rejects(softDeleteEntity(db, { ...actor, permissions: actor.permissions.filter(p => p !== "CONTACT_DELETE") }, target), /permission|authorized/i);
  const permission = await db.permission.findUniqueOrThrow({ where: { key: "CONTACT_DELETE" } });
  await db.rolePermission.deleteMany({ where: { roleId, permissionId: permission.id } });
  await assert.rejects(softDeleteEntity(db, actor, target), /permission|authorized/i);
  await db.rolePermission.create({ data: { roleId, permissionId: permission.id } });

  // Audit failure must roll back soft deletion and the recovery record together.
  await sql(`CREATE FUNCTION fail_delete_call_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'CONTACT_CALL_DELETED' THEN RAISE EXCEPTION 'Synthetic deletion audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_delete_call_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_delete_call_audit();`);
  await assert.rejects(softDeleteEntity(db, actor, target));
  assert.equal((await db.contactCall.findUniqueOrThrow({ where: { id: callId } })).deletedAt, null);
  assert.equal(await db.deletionRecord.count({ where: { entityType: "ContactCall", entityId: callId } }), 0);
  await sql('DROP TRIGGER fail_delete_call_audit ON "AuditLog"; DROP FUNCTION fail_delete_call_audit();');

  const deleted = await route.DELETE(request(true), context(callId));
  assert.equal(deleted.status, 200);
  const { deletion } = await deleted.json();
  assert.equal(Date.parse(deletion.undoUntil) - Date.parse(deletion.deletedAt), 10_000);
  assert.equal(Date.parse(deletion.purgeAfter) - Date.parse(deletion.deletedAt), 30 * 86_400_000);
  assert.equal((await route.DELETE(request(true), context(callId))).status, 409);
  assert.ok(!(await listCalls(db, actor, discoveryId)).calls.some(call => call.id === callId));
  for (const path of [[callId], [callId, "audio"]]) {
    assert.equal((await route.GET(new Request(`${base}/call`, { headers }), context(...path))).status, 404);
  }
  assert.equal((await route.GET(new Request(`${base}/call?download=1`, { headers }), context(callId, "audio"))).status, 404);
  await assert.rejects(saveTranscript(db, actor, discoveryId, callId, { text: "Not saved", language: "en", expectedVersion: 2, confirmed: true }), /not found/);
  await assert.rejects(saveExtraction(db, actor, discoveryId, callId, { transcriptId: historyBefore.transcripts[0].id, result: { schemaVersion: 1, summary: "", facts: [], findings: [] } }), /not found/);
  await assert.rejects(applyCallExtraction(db, actor, discoveryId, callId, { extractionId: historyBefore.extractions[0].id, expectedDiscoveryVersion: discoveryBefore.updatedAt.toISOString(), decisions: [], confirmed: true }), /not found/);
  await assert.rejects(undoCallChanges(db, actor, discoveryId, callId, randomUUID()), /not found/);
  assert.deepEqual(await readCallAudio(before.storageKey), audioBefore);
  assert.deepEqual(await db.discovery.findUniqueOrThrow({ where: { id: discoveryId } }), discoveryBefore);
  const admin = (await getEffectiveUser(actor.id, db))!;
  assert.ok((await listDeletedItems(db, admin)).deletedItems.some(item => item.entityId === callId && item.restoreAvailable));

  // A deleter without administrator recovery may Undo only their own single call,
  // before (not at) the exact ten-second deadline, with current permissions.
  const now = new Date(deletion.deletedAt);
  await assert.rejects(restoreDeletedItem(db, { ...actor, id: randomUUID() }, deletion.deletionRecordId, new Date(now.getTime() + 500)), /Undo|permission/i);
  await assert.rejects(restoreDeletedItem(db, actor, deletion.deletionRecordId, new Date(now.getTime() + 10_000)), /Undo/);
  await db.rolePermission.deleteMany({ where: { roleId, permissionId: permission.id } });
  await assert.rejects(restoreDeletedItem(db, actor, deletion.deletionRecordId, new Date(now.getTime() + 500)), /permission|authorized/i);
  await db.rolePermission.create({ data: { roleId, permissionId: permission.id } });
  await restoreDeletedItem(db, actor, deletion.deletionRecordId, new Date(now.getTime() + 500));
  assert.deepEqual(await db.contactCall.findUniqueOrThrow({ where: { id: callId } }), before);
  assert.deepEqual((await getCall(db, actor, discoveryId, callId)).transcripts, historyBefore.transcripts);
  assert.deepEqual((await getCall(db, actor, discoveryId, callId)).extractions, historyBefore.extractions);

  // Parent deletion prevents restoring a recording until the parent is active.
  const later = await softDeleteEntity(db, actor, target);
  await db.discovery.update({ where: { id: discoveryId }, data: { deletedAt: new Date() } });
  await assert.rejects(restoreDeletedItem(db, admin, later.deletionRecordId), /parent Discovery/);
  await db.discovery.update({ where: { id: discoveryId }, data: { deletedAt: null, updatedAt: discoveryBefore.updatedAt } });
  await assert.rejects(restoreDeletedItem(db, admin, later.deletionRecordId, later.purgeAfter), /expired/);
  assert.equal((await restoreRoute.POST(new Request(`${base}/restore`, { method: "POST", headers }), { params: Promise.resolve({ id: later.deletionRecordId }) })).status, 200);

  // Mock an external request in flight, delete and immediately Undo, then return
  // its response. The cancelled request must still be unable to save its draft.
  const oldKey = process.env.GROQ_API_KEY; const oldConfirmed = process.env.GROQ_FREE_PLAN_CONFIRMED;
  try {
    process.env.GROQ_API_KEY = "synthetic-deletion-test-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
    await db.contactCallTranscription.updateMany({ data: { createdAt: new Date(0), retryAt: null } });
    const transcriptionInput = { requestId: randomUUID(), expectedVersion: historyBefore.transcripts[0].version, language: "auto", externalProcessingConfirmed: true };
    await assert.rejects(transcribeCall(db, actor, discoveryId, callId, transcriptionInput, async () => {
      const removed = await softDeleteEntity(db, actor, target);
      await restoreDeletedItem(db, actor, removed.deletionRecordId);
      return Response.json({ text: "Discard this late result" });
    }), /expired/);
    const job = await db.contactCallTranscription.findUniqueOrThrow({ where: { id: transcriptionInput.requestId } });
    assert.equal(job.status, "FAILED"); assert.equal(job.errorCode, "RECORDING_DELETED"); assert.equal(job.text, null);
    const finalDelete = await softDeleteEntity(db, actor, target);
    let sends = 0;
    await assert.rejects(transcribeCall(db, actor, discoveryId, callId, { ...transcriptionInput, requestId: randomUUID() }, async () => { sends++; return Response.json({ text: "Never send" }); }), /not found/);
    assert.equal(sends, 0);
    await restoreDeletedItem(db, admin, finalDelete.deletionRecordId);
  } finally {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = oldKey;
    if (oldConfirmed === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = oldConfirmed;
  }
  assert.deepEqual(await db.discovery.findUniqueOrThrow({ where: { id: discoveryId } }), discoveryBefore);
  assert.deepEqual(await readCallAudio(before.storageKey), audioBefore);
  console.log("PASS: recording deletion authorization/confirmation/CSRF, cross-record denial, transactional rollback, hidden list/detail/audio/download/writes, 10-second self Undo, permission revocation, 30-day recovery/expiry, parent conflict, retained history/audio, and deletion during mocked transcription.");
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, readdir, mkdtemp, realpath, unlink, rmdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { PrismaClient } from "@prisma/client";
import type { CallFact } from "../src/lib/contact-call-contract";

// Opt-in real PostgreSQL check. Fixtures exist only in this generated schema.
// No tests modify public records or use real staff credentials.
const schema = `call_test_${randomUUID().replaceAll("-", "")}`;
const sourceUrl = new URL(process.env.DATABASE_URL!);
if (!["127.0.0.1", "localhost"].includes(sourceUrl.hostname) || sourceUrl.port !== "55432" || sourceUrl.pathname !== "/neptrails_discovery") throw new Error("Use only the standalone loopback development database.");
sourceUrl.searchParams.set("schema", schema);
process.env.DATABASE_URL = sourceUrl.toString();
process.env.DIRECT_URL = sourceUrl.toString();
const client = new PrismaClient({ datasourceUrl: sourceUrl.toString() });
let audioRoot = "";

function sql(query: string) {
  if (!/^call_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Invalid isolated schema.");
  return new Promise<void>((resolve, reject) => {
    const child = execFile("docker", ["compose", "exec", "-T", "database", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q'], (error) => error ? reject(new Error("Isolated call test SQL failed.")) : resolve());
    child.stdin!.end(`DO $$ BEGIN IF current_database() <> 'neptrails_discovery' THEN RAISE EXCEPTION 'Wrong database'; END IF; END $$;\nSET search_path TO "${schema}", public;\n${query}`);
  });
}
const fact = (field: CallFact["field"], value: string): CallFact => ({ field, value, evidence: value, timestamp: null, confidence: "HIGH" });

async function main() {
  try {
    await sql(`CREATE SCHEMA "${schema}";`);
    for (const entry of (await readdir("prisma/migrations")).sort()) {
      if (/^\d/.test(entry)) await sql(await readFile(`prisma/migrations/${entry}/migration.sql`, "utf8"));
    }
    audioRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), "call-audio-test-")));
    process.env.CONTACT_CALL_AUDIO_ROOT = audioRoot;
    const service = await import("../src/server/calls/contact-calls");
    const { getEffectiveUser } = await import("../src/server/auth/permissions");
    const { createSession } = await import("../src/server/auth/session");
    const { SESSION_COOKIE_NAME } = await import("../src/server/auth/config");
    const route = await import("../src/app/api/discoveries/[id]/calls/[[...path]]/route");
    const permissions = ["DISCOVERY_VIEW", "CONTACT_VIEW", "CONTACT_CREATE", "CONTACT_DELETE", "DELETED_ITEMS_VIEW", "DISCOVERY_EDIT", "EXPORT_DATA"];
    const role = await client.role.create({ data: { name: "CALL_TEST", rolePermissions: { create: permissions.map((key) => ({ permission: { create: { key } } })) } } });
    const user = await client.user.create({ data: { name: "Call Test", email: `call-${randomUUID()}@example.invalid`, passwordHash: "unused-fixture", userRoles: { create: { roleId: role.id } } } });
    const actor = (await getEffectiveUser(user.id, client))!;
    const discovery = await client.discovery.create({ data: { name: "Source name", propertyName: "Original Hotel", phone: "9841234567", finalpointFid: "source-string", details: "Source details" } });
    const other = await client.discovery.create({ data: { propertyName: "Other Hotel" } });
    const base = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const session = await createSession(actor.id, {}, client);
    const headers = { cookie: `${SESSION_COOKIE_NAME}=${session.rawToken}`, origin: new URL(base).origin };
    function context(...segments: string[]) { return { params: Promise.resolve({ id: discovery.id, path: segments }) }; }
    const audio = Buffer.alloc(16044); audio.write("RIFF"); audio.writeUInt32LE(audio.length - 8, 4); audio.write("WAVEfmt ", 8); audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(8000, 24); audio.writeUInt32LE(16000, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write("data", 36); audio.writeUInt32LE(16000, 40);
    const upload = new FormData(); upload.set("audio", new File([audio], "fixture.wav", { type: "audio/wav" }));
    upload.set("metadata", JSON.stringify({ calledAt: new Date().toISOString(), direction: "OUTGOING", contactName: "Fixture contact", consentConfirmed: true, consentAt: new Date().toISOString(), consentNote: "Synthetic consent fixture" }));
    const uploaded = await route.POST(new Request(`${base}/api/discoveries/${discovery.id}/calls`, { method: "POST", headers, body: upload }), context());
    assert.equal(uploaded.status, 201, JSON.stringify(await uploaded.clone().json()));
    const call = await uploaded.json() as { id: string };
    const list = await service.listCalls(client, actor, discovery.id); assert.equal(list.calls[0].stage, "Waiting for transcript");
    const range = await route.GET(new Request(`${base}/audio`, { headers: { ...headers, range: "bytes=0-43" } }), context(call.id, "audio"));
    assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 44); assert.equal(range.headers.get("cache-control"), "private, no-store");
    assert.equal((await route.GET(new Request(`${base}/audio`, { headers }), { params: Promise.resolve({ id: other.id, path: [call.id, "audio"] }) })).status, 404);
    const text = "[00:01] Owner: Original Hotel. Pokhara. 9851234567. New name. Lalitpur. Kathmandu.";
    const transcript = await service.saveTranscript(client, actor, discovery.id, call.id, { text, language: "English", expectedVersion: 0, confirmed: true });
    await assert.rejects(service.saveTranscript(client, actor, discovery.id, call.id, { text, language: "English", expectedVersion: 0, confirmed: true }), /newer transcript/);
    const extract = (facts: CallFact[], transcriptId = transcript.id) => service.saveExtraction(client, actor, discovery.id, call.id, { transcriptId, result: { schemaVersion: 1, summary: "Test summary", facts, findings: [] } });
    await assert.rejects(extract([{ ...fact("address", "Pokhara"), evidence: "Invented quote" }]), /exactly/);
    await assert.rejects(extract([{ ...fact("address", "Pokhara"), timestamp: "12:59" }]), /timestamps present/);
    const unchanged = await extract([fact("propertyName", "Original Hotel")]);
    const currentVersion = async () => (await client.discovery.findUniqueOrThrow({ where: { id: discovery.id } })).updatedAt.toISOString();
    const sameVersion = await currentVersion();
    const same = await service.applyCallExtraction(client, actor, discovery.id, call.id, { extractionId: unchanged.id, expectedDiscoveryVersion: sameVersion, confirmed: true, decisions: [{ field: "propertyName", action: "APPLY" }] });
    assert.deepEqual(same.changes, []); assert.equal(await currentVersion(), sameVersion);
    assert.equal(await client.auditLog.count({ where: { action: "CONTACT_CALL_CHANGES_APPLIED" } }), 0);
    const extraction = await extract([fact("address", "Pokhara"), fact("primary.number", "9851234567")]);
    const input = { extractionId: extraction.id, expectedDiscoveryVersion: await currentVersion(), confirmed: true, decisions: [{ field: "address", action: "APPLY" }, { field: "primary.number", action: "ADD_ALTERNATIVE", targetSlot: "secondary" }] };
    // Fail the audit write to prove the whole business operation rolls back.
    await sql(`CREATE FUNCTION fail_call_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'CONTACT_CALL_CHANGES_APPLIED' THEN RAISE EXCEPTION 'Test audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_call_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_call_audit();`);
    await assert.rejects(service.applyCallExtraction(client, actor, discovery.id, call.id, input));
    assert.equal((await client.discovery.findUniqueOrThrow({ where: { id: discovery.id } })).address, null);
    assert.equal(await client.contactCallChangeSet.count({ where: { extractionId: extraction.id } }), 0);
    await sql('DROP TRIGGER fail_call_audit ON "AuditLog"; DROP FUNCTION fail_call_audit();');
    const receipt = await service.applyCallExtraction(client, actor, discovery.id, call.id, input);
    assert.equal((receipt.changes as unknown[]).length, 2);
    const retry = await service.applyCallExtraction(client, actor, discovery.id, call.id, input);
    assert.equal(retry.id, receipt.id); assert.equal(await client.contactCallChangeSet.count({ where: { extractionId: extraction.id } }), 1);
    await service.undoCallChanges(client, actor, discovery.id, call.id, receipt.id, new Date(receipt.appliedAt.getTime() + 500));
    const reverted = await client.discovery.findUniqueOrThrow({ where: { id: discovery.id } });
    assert.equal(reverted.address, null); assert.equal(reverted.phoneContacts, null); assert.equal(reverted.phone, discovery.phone); assert.equal(reverted.finalpointFid, discovery.finalpointFid); assert.equal(reverted.fid, discovery.fid); assert.equal(reverted.status, discovery.status); assert.equal(reverted.details, discovery.details);
    assert.equal(await client.contactCallTranscript.count(), 1); assert.equal(await client.contactCallExtraction.count(), 2);
    await assert.rejects(service.undoCallChanges(client, actor, discovery.id, call.id, receipt.id), /already reverted/);
    // Old confirmation cannot overwrite a newer value.
    const stale = await extract([fact("address", "Pokhara")]); const staleVersion = await currentVersion();
    await client.discovery.update({ where: { id: discovery.id }, data: { address: "Lalitpur", updatedAt: new Date(Date.now() + 1000) } });
    await assert.rejects(service.applyCallExtraction(client, actor, discovery.id, call.id, { extractionId: stale.id, expectedDiscoveryVersion: staleVersion, confirmed: true, decisions: [{ field: "address", action: "APPLY" }] }), /changed after/);
    const staleReceipt = await service.applyCallExtraction(client, actor, discovery.id, call.id, { extractionId: stale.id, expectedDiscoveryVersion: await currentVersion(), confirmed: true, decisions: [{ field: "address", action: "APPLY" }] });
    await client.discovery.update({ where: { id: discovery.id }, data: { address: "Kathmandu", updatedAt: new Date(Date.now() + 2000) } });
    await assert.rejects(service.undoCallChanges(client, actor, discovery.id, call.id, staleReceipt.id, new Date(staleReceipt.appliedAt.getTime() + 500)), /newer work/);
    // Undo expiry and the administrator recovery path.
    const exp = await extract([fact("name", "New name")]);
    const expReceipt = await service.applyCallExtraction(client, actor, discovery.id, call.id, { extractionId: exp.id, expectedDiscoveryVersion: await currentVersion(), confirmed: true, decisions: [{ field: "name", action: "APPLY" }] });
    await assert.rejects(service.undoCallChanges(client, actor, discovery.id, call.id, expReceipt.id, new Date(expReceipt.appliedAt.getTime() + 10_001)), /10 seconds/);
    await client.rolePermission.create({ data: { role: { connect: { id: role.id } }, permission: { create: { key: "DELETED_ITEMS_RESTORE" } } } });
    await service.undoCallChanges(client, actor, discovery.id, call.id, expReceipt.id, new Date(expReceipt.appliedAt.getTime() + 20_000));
    const next = await extract([fact("name", "New name")]);
    const nextReceipt = await service.applyCallExtraction(client, actor, discovery.id, call.id, { extractionId: next.id, expectedDiscoveryVersion: await currentVersion(), confirmed: true, decisions: [{ field: "name", action: "APPLY" }] });
    await assert.rejects(service.undoCallChanges(client, actor, discovery.id, call.id, nextReceipt.id, new Date(nextReceipt.recoveryUntil.getTime() + 1)), /30 days/);
    // Mutations recheck permissions even if the request's actor object is stale.
    const editPermission = await client.permission.findUniqueOrThrow({ where: { key: "DISCOVERY_EDIT" } });
    await client.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: editPermission.id } });
    await assert.rejects(service.applyCallExtraction(client, actor, discovery.id, call.id, input), /permission|authorized/i);
    await client.rolePermission.create({ data: { roleId: role.id, permissionId: editPermission.id } });
    // Concurrent reviews produce at most one batch.
    const concurrent = await extract([fact("address", "Pokhara")]);
    const concurrentInput = { extractionId: concurrent.id, expectedDiscoveryVersion: await currentVersion(), confirmed: true, decisions: [{ field: "address", action: "APPLY" }] };
    const results = await Promise.allSettled([service.applyCallExtraction(client, actor, discovery.id, call.id, concurrentInput), service.applyCallExtraction(client, actor, discovery.id, call.id, concurrentInput)]);
    assert.ok(results.some((r) => r.status === "fulfilled")); assert.equal(await client.contactCallChangeSet.count({ where: { extractionId: concurrent.id } }), 1);
    const obsolete = await extract([fact("address", "Pokhara")]);
    await service.saveTranscript(client, actor, discovery.id, call.id, { text, language: "English", expectedVersion: 1, confirmed: true });
    await assert.rejects(service.applyCallExtraction(client, actor, discovery.id, call.id, { ...concurrentInput, extractionId: obsolete.id, expectedDiscoveryVersion: await currentVersion() }), /transcript has changed/);
    await client.discovery.update({ where: { id: discovery.id }, data: { deletedAt: new Date() } });
    await assert.rejects(service.getCall(client, actor, discovery.id, call.id), /not found/);
    assert.equal((await route.GET(new Request(`${base}/audio`, { headers }), context(call.id, "audio"))).status, 404);
    await client.discovery.update({ where: { id: discovery.id }, data: { deletedAt: null } });
    assert.equal((await service.getCall(client, actor, discovery.id, call.id)).transcripts.length, 2);
    assert.equal(await client.contactLog.count(), 0); assert.equal(await client.discoveryStatusHistory.count(), 0);
    const oldFreeConfirmation = process.env.GROQ_FREE_PLAN_CONFIRMED;
    process.env.GROQ_FREE_PLAN_CONFIRMED = "false";
    try {
      const disabled = await route.POST(new Request(`${base}/transcribe`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ requestId: randomUUID(), expectedVersion: 2, language: "auto", externalProcessingConfirmed: true }) }), context(call.id, "transcribe"));
      assert.equal(disabled.status, 503);
      assert.equal((await disabled.json()).error.code, "CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE");
    } finally {
      if (oldFreeConfirmation === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = oldFreeConfirmation;
    }
    const { testGroqCalls } = await import("./test-groq-calls");
    await testGroqCalls(client, actor, discovery.id, other.id, call.id, role.id);
    const { testGroqExtraction } = await import("./test-groq-extraction");
    await testGroqExtraction(client, actor, discovery.id, other.id, role.id, headers, base, sql);
    const { testCallDeletion } = await import("./test-call-deletion");
    await testCallDeletion(client, actor, discovery.id, other.id, call.id, role.id, headers, base, sql);
    const { testGroupedContacts } = await import("./test-grouped-contacts");
    await testGroupedContacts(client, actor);
    console.log("PASS: isolated migration, authenticated upload/playback, cross-record denial, transcript evidence/revisions, no-op review, atomic rollback, idempotent apply, exact Undo, stale apply/revert, 10-second expiry, 30-day administrator recovery, current permission checks, concurrent apply, deleted-record access and source preservation.");
  } finally {
    await client.$disconnect();
    const { prisma } = await import("../src/lib/db/prisma"); await prisma.$disconnect();
    await sql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`);
    if (audioRoot) {
      for (const filename of await readdir(audioRoot)) {
        if (!/^[a-f0-9-]{36}\.(wav|mp3|m4a|ogg|webm)$/.test(filename)) throw new Error("Unexpected test audio file; cleanup stopped.");
        await unlink(path.join(audioRoot, filename));
      }
      await rmdir(audioRoot);
    }
  }
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Contact call integration test failed."); process.exitCode = 1; });

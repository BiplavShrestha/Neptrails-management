import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "../src/server/auth/types";
import { applyCallExtraction, createCall, getCall, saveExtraction, saveTranscript, undoCallChanges } from "../src/server/calls/contact-calls";
import { extractCall } from "../src/server/calls/extract-call";
import { softDeleteEntity, restoreDeletedItem } from "../src/server/deletion/recoverable-deletion";
import * as route from "../src/app/api/discoveries/[id]/calls/[[...path]]/route";

// Run only inside test-contact-calls' generated schema; never calls real Groq.
export async function testGroqExtraction(client: PrismaClient, actor: AuthUser, discoveryId: string, otherId: string, roleId: string, headers: Record<string, string>, base: string, sql: (query: string) => Promise<void>) {
  const oldKey = process.env.GROQ_API_KEY; const oldFree = process.env.GROQ_FREE_PLAN_CONFIRMED;
  const call = await createCall(client, actor, discoveryId, { calledAt: new Date().toISOString(), contactName: "Extraction fixture", direction: "OUTGOING", consentConfirmed: true, consentNote: "Synthetic text only", consentAt: new Date().toISOString() }, { storageKey: `${randomUUID()}.wav`, audioMime: "audio/wav", audioBytes: 1, audioSha256: "synthetic-unused" });
  const text = "नमस्ते. My hotel name is Test Hotel. My name is Bipalab. My number is 9999999.";
  const result = { schemaVersion: 1, summary: "Synthetic hotel conversation", facts: [{ field: "propertyName", value: "Test Hotel", evidence: "My hotel name is Test Hotel.", timestamp: null, confidence: "HIGH" }], findings: [{ category: "OTHER", text: "Caller name and phone require staff mapping.", evidence: "My name is Bipalab. My number is 9999999." }] };
  const response = () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
  let version = 0;
  let transcriptId = "";
  let sends = 0;
  const provider: typeof fetch = async () => { sends++; return response(); };
  const input = () => ({ requestId: randomUUID(), transcriptId, externalProcessingConfirmed: true });
  const run = (body = input(), fetcher = provider) => extractCall(client, actor, discoveryId, call.id, body, fetcher);
  const revise = async (content = text) => {
    const saved = await saveTranscript(client, actor, discoveryId, call.id, { text: content, language: "Nepali / English", expectedVersion: version, confirmed: true });
    version = saved.version; transcriptId = saved.id;
    // Synthetic admission fixtures only: age attempts to isolate each scenario.
    await client.contactCallExtractionRequest.updateMany({ data: { createdAt: new Date(Date.now() - 120_000) } });
  };
  const context = () => ({ params: Promise.resolve({ id: discoveryId, path: [call.id, "extract"] }) });
  const post = (body: unknown, suppliedHeaders = headers) => route.POST(new Request(`${base}/extract`, { method: "POST", headers: { ...suppliedHeaders, "Content-Type": "application/json" }, body: JSON.stringify(body) }), context());
  try {
    process.env.GROQ_API_KEY = "fake-extraction-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "false";
    await revise();
    assert.equal((await post(input())).status, 503);
    process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
    assert.equal((await post(input(), { origin: new URL(base).origin })).status, 401);
    assert.equal((await post(input(), { ...headers, origin: "https://other.invalid" })).status, 403);
    assert.equal((await post({ ...input(), externalProcessingConfirmed: false })).status, 400);
    await assert.rejects(extractCall(client, actor, otherId, call.id, input(), provider), /not found/);
    await assert.rejects(extractCall(client, { ...actor, permissions: actor.permissions.filter((p) => p !== "EXPORT_DATA") }, discoveryId, call.id, input(), provider), /permission|authorized/i);
    assert.equal(sends, 0);
    const before = await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } });
    const body = input();
    const generated = (await run(body)).latest!;
    assert.equal(generated.status, "SUCCEEDED"); assert.ok(generated.extractionId);
    assert.equal((await getCall(client, actor, discoveryId, call.id)).automaticExtraction.latest!.id, generated.id);
    assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } }), before);
    assert.equal((await run(body)).latest!.id, generated.id);
    assert.equal((await run()).latest!.id, generated.id); assert.equal(sends, 1);
    assert.equal((await post(body)).status, 200); // Exact route retry never hits network.
    assert.equal(await client.contactCallChangeSet.count({ where: { extractionId: generated.extractionId! } }), 0);
    await assert.rejects(applyCallExtraction(client, actor, discoveryId, call.id, { extractionId: generated.extractionId, expectedDiscoveryVersion: before.updatedAt.toISOString(), decisions: [{ field: "propertyName", action: "APPLY" }], confirmed: false }));
    const receipt = await applyCallExtraction(client, actor, discoveryId, call.id, { extractionId: generated.extractionId, expectedDiscoveryVersion: before.updatedAt.toISOString(), decisions: [{ field: "propertyName", action: "APPLY" }], confirmed: true });
    assert.equal((await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } })).propertyName, "Test Hotel");
    await undoCallChanges(client, actor, discoveryId, call.id, receipt.id);
    const undone = await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } });
    for (const key of ["propertyName", "name", "phone", "phoneContacts", "status", "finalpointFid", "fid"] as const) assert.deepEqual(undone[key], before[key]);
    await revise();
    await assert.rejects(run(body), /latest saved/);
    await assert.rejects(run({ ...input(), requestId: body.requestId }), /another extraction/);
    // Duplicate requests while provider is pending result in exactly one send.
    let start!: () => void; let release!: () => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    const pending = run(input(), async () => { start(); await released; return provider("unused"); });
    await started;
    try { assert.equal((await run()).latest!.status, "PROCESSING"); } finally { release(); }
    assert.equal((await pending).latest!.status, "SUCCEEDED"); assert.equal(sends, 2);
    // A corrected transcript cancels pending output; it cannot import stale facts.
    await revise();
    const changing = input();
    await assert.rejects(run(changing, async () => { await revise(); return response(); }), /transcript changed/i);
    assert.equal((await client.contactCallExtractionRequest.findUniqueOrThrow({ where: { id: changing.requestId } })).errorCode, "TRANSCRIPT_CHANGED");
    assert.equal(await client.contactCallExtraction.count({ where: { transcriptId: changing.transcriptId } }), 0);
    // Manual imports arriving in flight are not silently replaced by late AI.
    const manual = input();
    await assert.rejects(run(manual, async () => { await saveExtraction(client, actor, discoveryId, call.id, { transcriptId, result }); return response(); }), /Another extraction/);
    assert.equal(await client.contactCallExtraction.count({ where: { transcriptId } }), 1);
    await revise();
    const invalid = await run(input(), async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ...result, facts: [{ ...result.facts[0], evidence: "invented" }] }) } }] }));
    assert.equal(invalid.latest!.errorCode, "INVALID_RESPONSE");
    assert.equal(await client.contactCallExtraction.count({ where: { transcriptId } }), 0);
    const quotaBody = input();
    const quota = await run(quotaBody, async () => new Response("secret upstream", { status: 429, headers: { "retry-after": "120" } }));
    assert.equal(quota.latest!.errorCode, "RATE_LIMITED"); assert.doesNotMatch(JSON.stringify(quota), /secret upstream|fake-extraction-key/);
    assert.equal((await run(quotaBody)).latest!.id, quota.latest!.id);
    await assert.rejects(run(), /cooldown/);
    await client.contactCallExtractionRequest.update({ where: { id: quota.latest!.id }, data: { retryAt: new Date(0) } });
    // Current permission, not a stale request actor, controls sending/completion.
    const permission = await client.permission.findUniqueOrThrow({ where: { key: "EXPORT_DATA" } });
    await client.rolePermission.deleteMany({ where: { roleId, permissionId: permission.id } });
    await assert.rejects(run(), /permission|authorized/i);
    await client.rolePermission.create({ data: { roleId, permissionId: permission.id } });
    await assert.rejects(run(input(), async () => {
      await client.rolePermission.deleteMany({ where: { roleId, permissionId: permission.id } }); return response();
    }), /permission|authorized/i);
    await client.rolePermission.create({ data: { roleId, permissionId: permission.id } });
    assert.equal(await client.contactCallExtraction.count({ where: { transcriptId } }), 0);
    await revise();
    const deleted = input();
    await assert.rejects(run(deleted, async () => {
      const deletion = await softDeleteEntity(client, actor, { entityType: "ContactCall", entityId: call.id, discoveryId });
      await restoreDeletedItem(client, actor, deletion.deletionRecordId);
      return response();
    }), /cancelled/);
    assert.equal((await client.contactCallExtractionRequest.findUniqueOrThrow({ where: { id: deleted.requestId } })).errorCode, "RECORDING_DELETED");
    assert.equal(await client.contactCallExtraction.count({ where: { transcriptId } }), 0);
    await revise();
    // A failing completion audit rolls back both suggestions and SUCCEEDED state.
    await sql(`CREATE FUNCTION fail_extract_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'CONTACT_CALL_EXTRACTION_COMPLETED' THEN RAISE EXCEPTION 'Test audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_extract_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_extract_audit();`);
    try {
      const failed = await run(); assert.equal(failed.latest!.status, "FAILED");
      assert.equal(await client.contactCallExtraction.count({ where: { transcriptId } }), 0);
    } finally { await sql('DROP TRIGGER fail_extract_audit ON "AuditLog"; DROP FUNCTION fail_extract_audit();'); }
    await revise("न".repeat(4001));
    await assert.rejects(run(), /12,000/);
    await revise();
    // Local caps and expired leases are durable across request instances.
    const expiredId = randomUUID();
    await client.contactCallExtractionRequest.create({ data: { id: expiredId, transcriptId, model: "fixture", status: "PROCESSING", expiresAt: new Date(0), createdAt: new Date(0), createdById: actor.id } });
    assert.equal((await run({ ...input(), requestId: expiredId })).latest!.status, "PROCESSING");
    const fixtureIds = Array.from({ length: 5 }, () => randomUUID());
    await client.contactCallExtractionRequest.createMany({ data: fixtureIds.map((id) => ({ id, transcriptId, model: "fixture", status: "FAILED", expiresAt: new Date(0), createdById: actor.id })) });
    await assert.rejects(run(), /limit/);
    await client.contactCallExtractionRequest.updateMany({ where: { id: { in: fixtureIds } }, data: { createdAt: new Date(Date.now() - 120_000) } });
    assert.equal((await run()).latest!.status, "SUCCEEDED");
    assert.equal(await client.contactLog.count(), 0); assert.equal(await client.discoveryStatusHistory.count(), 0);
    console.log("PASS: automatic extraction permissions/consent, no field writes, duplicate suppression, strict evidence, stale revision/manual import, quota, deletion+Undo cancellation, atomic audit rollback, confirmed apply+Undo, byte limits and expired leases (mock Groq).");
  } finally {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = oldKey;
    if (oldFree === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = oldFree;
  }
}

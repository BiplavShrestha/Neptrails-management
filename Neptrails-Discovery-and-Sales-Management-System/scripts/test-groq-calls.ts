import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { AuthUser } from "../src/server/auth/types";
import { createCall, getCall, saveTranscript } from "../src/server/calls/contact-calls";
import { transcribeCall } from "../src/server/calls/transcribe-call";
import { GROQ_ENDPOINT } from "../src/server/calls/groq-transcription";

// Called ONLY by the isolated-schema harness. Every provider request is mocked.
export async function testGroqCalls(client: PrismaClient, actor: AuthUser, discoveryId: string, otherId: string, existingCallId: string, roleId: string) {
  const oldKey = process.env.GROQ_API_KEY; const oldConfirmation = process.env.GROQ_FREE_PLAN_CONFIRMED;
  const stored = await client.contactCall.findUniqueOrThrow({ where: { id: existingCallId } });
  const call = await createCall(client, actor, discoveryId, { calledAt: new Date().toISOString(), contactName: "Synthetic Groq fixture", direction: "OUTGOING", consentConfirmed: true, consentNote: "Synthetic recording only", consentAt: new Date().toISOString() }, { storageKey: `${randomUUID()}.wav`, audioMime: stored.audioMime, audioBytes: stored.audioBytes, audioSha256: stored.audioSha256 });
  // Use the existing private synthetic WAV, without duplicating storage keys.
  const { readCallAudio, storeCallAudio } = await import("../src/server/calls/audio-storage");
  const fixtureAudio = await storeCallAudio(await readCallAudio(stored.storageKey));
  await client.contactCall.update({ where: { id: call.id }, data: fixtureAudio });
  const initialDiscovery = await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } });
  let requests = 0;
  const provider: typeof fetch = async (url, init) => { assert.equal(url, GROQ_ENDPOINT); assert.equal((init?.body as FormData).get("language"), "ne"); requests++; return Response.json({ text: "नमस्ते. This is a synthetic hotel call.", language: "nepali" }); };
  const input = (expectedVersion = 0) => ({ requestId: randomUUID(), expectedVersion, language: "ne", externalProcessingConfirmed: true });
  const run = (body = input(), fetcher = provider) => transcribeCall(client, actor, discoveryId, call.id, body, fetcher);
  try {
    process.env.GROQ_API_KEY = "fake-groq-test-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "false";
    await assert.rejects(run(), /Disabled/); assert.equal(requests, 0);
    process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
    for (const language of ["auto", "bn"]) await assert.rejects(run({ ...input(), language }), /select Nepali or English/);
    await assert.rejects(run({ ...input(), externalProcessingConfirmed: false }), /Confirm external/);
    await assert.rejects(transcribeCall(client, { ...actor, permissions: actor.permissions.filter((p) => p !== "EXPORT_DATA") }, discoveryId, call.id, input(), provider), /permission|authorized/i);
    await assert.rejects(transcribeCall(client, actor, otherId, call.id, input(), provider), /not found/);
    assert.equal(requests, 0);
    // Old auto-detected drafts remain readable but must not block an explicit-language retry.
    const legacy = await client.contactCallTranscription.create({ data: { id: randomUUID(), callId: call.id, baseVersion: 0, requestedLanguage: "auto", model: "whisper-large-v3", status: "SUCCEEDED", text: "Legacy auto-detected draft", language: "bengali", expiresAt: new Date(), createdById: actor.id } });
    const body = input(); const draft = (await run(body)).latest!;
    assert.equal(draft.status, "SUCCEEDED"); assert.match(draft.text!, /नमस्ते/);
    assert.notEqual(draft.id, legacy.id);
    assert.equal(draft.requestedLanguage, "ne");
    assert.equal((await client.contactCallTranscription.findUniqueOrThrow({ where: { id: legacy.id } })).text, legacy.text);
    assert.equal(await client.contactCallTranscript.count({ where: { callId: call.id } }), 0);
    assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } }), initialDiscovery);
    assert.equal((await run(body)).latest!.id, draft.id);
    assert.equal((await run()).latest!.id, draft.id); assert.equal(requests, 1);
    await assert.rejects(run({ ...body, language: "en" }), /different transcription/);
    await assert.rejects(saveTranscript(client, actor, discoveryId, call.id, { text: "Reviewed", language: "ne", expectedVersion: 0, confirmed: false, sourceTranscriptionId: draft.id }));
    await assert.rejects(saveTranscript(client, actor, discoveryId, existingCallId, { text: "Reviewed", language: "ne", expectedVersion: 2, confirmed: true, sourceTranscriptionId: draft.id }), /unavailable/);
    const accepted = await saveTranscript(client, actor, discoveryId, call.id, { text: "Reviewed synthetic transcript", language: "Nepali / English", expectedVersion: 0, confirmed: true, sourceTranscriptionId: draft.id });
    assert.equal((await client.contactCallTranscript.findUniqueOrThrow({ where: { id: accepted.id } })).method, "GROQ_WHISPER_REVIEWED");
    assert.equal((await client.contactCallTranscription.findUniqueOrThrow({ where: { id: draft.id } })).text, draft.text);
    await assert.rejects(saveTranscript(client, actor, discoveryId, call.id, { text: "Again", language: "ne", expectedVersion: 1, confirmed: true, sourceTranscriptionId: draft.id }), /unavailable/);
    // Two requests while the provider is processing must result in one upload.
    let release!: () => void; let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => { started = resolve; });
    const releasePromise = new Promise<void>((resolve) => { release = resolve; });
    const delayed: typeof fetch = async (url, init) => { started(); await releasePromise; return provider(url, init); };
    const active = run(input(1), delayed); await startedPromise;
    let duplicate;
    try { duplicate = await run(input(1)); } finally { release(); }
    assert.equal(duplicate.latest!.status, "PROCESSING");
    const second = (await active).latest!; assert.equal(second.status, "SUCCEEDED"); assert.equal(requests, 2);
    // Saving a newer manual revision makes the earlier AI draft stale.
    await saveTranscript(client, actor, discoveryId, call.id, { text: "Newer human revision", language: "ne", expectedVersion: 1, confirmed: true });
    await assert.rejects(saveTranscript(client, actor, discoveryId, call.id, { text: "stale", language: "ne", expectedVersion: 2, confirmed: true, sourceTranscriptionId: second.id }), /older transcript/);
    const quotaBody = input(2); let quotaRequests = 0;
    const quota = await run(quotaBody, async () => { quotaRequests++; return new Response("private upstream error", { status: 429, headers: { "retry-after": "120" } }); });
    assert.equal(quota.latest!.status, "FAILED"); assert.equal(quota.latest!.errorCode, "RATE_LIMITED");
    assert.ok(quota.latest!.retryAt); assert.doesNotMatch(JSON.stringify(quota), /private upstream|fake-groq-test-key/);
    assert.equal((await run(quotaBody)).latest!.errorCode, "RATE_LIMITED");
    await assert.rejects(run(input(2)), /cooldown/); assert.equal(quotaRequests, 1);
    await client.contactCallTranscription.update({ where: { id: quota.latest!.id }, data: { retryAt: new Date(0) } });
    const exportPermission = await client.permission.findUniqueOrThrow({ where: { key: "EXPORT_DATA" } });
    // A stale request actor cannot send after its current permission is removed.
    await client.rolePermission.deleteMany({ where: { roleId, permissionId: exportPermission.id } });
    await assert.rejects(run(input(2)), /permission|authorized/i);
    await client.rolePermission.create({ data: { roleId, permissionId: exportPermission.id } });
    // Nor may it receive/store a draft after revocation during the network call.
    await assert.rejects(run(input(2), async () => {
      await client.rolePermission.deleteMany({ where: { roleId, permissionId: exportPermission.id } });
      return Response.json({ text: "Must not be saved" });
    }), /permission|authorized/i);
    await client.rolePermission.create({ data: { roleId, permissionId: exportPermission.id } });
    assert.equal(await client.contactCallTranscription.count({ where: { text: "Must not be saved" } }), 0);
    await assert.rejects(run(input(2), async () => {
      await client.discovery.update({ where: { id: discoveryId }, data: { deletedAt: new Date() } });
      return Response.json({ text: "Deleted during processing" });
    }), /not found/);
    await assert.rejects(getCall(client, actor, discoveryId, call.id), /not found/);
    await client.discovery.update({ where: { id: discoveryId }, data: { deletedAt: null, updatedAt: initialDiscovery.updatedAt } });
    assert.equal(await client.contactCallTranscription.count({ where: { text: "Deleted during processing" } }), 0);
    // Metadata limits and checksums prevent external upload of oversized/tampered files.
    await client.contactCall.update({ where: { id: call.id }, data: { audioBytes: 25_000_001 } });
    await assert.rejects(run(input(2)), /25 MB/);
    await client.contactCall.update({ where: { id: call.id }, data: { audioBytes: stored.audioBytes, audioSha256: "incorrect" } });
    const tampered = await run(input(2)); assert.equal(tampered.latest!.errorCode, "INVALID_AUDIO");
    await client.contactCall.update({ where: { id: call.id }, data: { audioSha256: stored.audioSha256 } });
    const timeoutBody = input(2);
    await assert.rejects(run(timeoutBody, async () => {
      await client.contactCallTranscription.update({ where: { id: timeoutBody.requestId }, data: { expiresAt: new Date(0) } });
      return Response.json({ text: "Too late" });
    }), /expired/);
    assert.equal((await run(timeoutBody)).latest!.status, "FAILED");
    const afterRetry = (await run(input(2))).latest!; assert.equal(afterRetry.status, "SUCCEEDED");
    const reviewed = await saveTranscript(client, actor, discoveryId, call.id, { text: afterRetry.text, language: "ne", expectedVersion: 2, sourceTranscriptionId: afterRetry.id, confirmed: true });
    assert.equal(reviewed.version, 3);
    // Durable request cap covers all callers/processes; fixtures never hit Groq.
    const now = new Date();
    await client.contactCallTranscription.createMany({ data: Array.from({ length: 20 }, () => ({ id: randomUUID(), callId: call.id, baseVersion: 3, requestedLanguage: "auto", model: "whisper-large-v3", status: "FAILED", expiresAt: now, createdById: actor.id })) });
    await assert.rejects(run(input(3)), /request limit/);
    assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: discoveryId } }), initialDiscovery);
    assert.equal(await client.contactCallExtraction.count({ where: { transcript: { callId: call.id } } }), 0);
    const audits = await client.auditLog.findMany({ where: { entityId: call.id } });
    assert.doesNotMatch(JSON.stringify(audits), /fake-groq-test-key|नमस्ते|synthetic hotel call|private upstream/);
    console.log("PASS: Groq mocked integration: disabled config, consent/export authorization, drafts, idempotence, concurrent submission, reviewed provenance, stale drafts, quota cooldown, revocation/deletion, size/checksum, expiry, durable request cap, source preservation and secret-free audit.");
  } finally {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = oldKey;
    if (oldConfirmation === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = oldConfirmation;
  }
}

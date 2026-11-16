import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { AuthUser } from "../src/server/auth/types";
import { applyCallExtraction, createCall, saveExtraction, saveTranscript, undoCallChanges } from "../src/server/calls/contact-calls";
import { extractCall } from "../src/server/calls/extract-call";
import { getDiscoveryPhoneContacts, listDiscoveries, updateDiscovery, updateDiscoveryPhoneContacts } from "../src/server/discoveries/discovery-management";
import { readPhoneContacts } from "../src/lib/discovery-phone-contacts";

// Called only by the isolated call_test_<uuid> harness. No real customer data or provider I/O.
export async function testGroupedContacts(rawClient: PrismaClient, actor: AuthUser) {
  const schema = new URL(process.env.DATABASE_URL!).searchParams.get("schema");
  if (!schema || !/^call_test_[a-f0-9]{32}$/.test(schema)) throw new Error("Grouped-contact tests require the isolated call schema.");
  // Prisma restricts search_path to the test schema; PostGIS lives in public.
  // Add public only inside these test transactions, never changing database/role defaults.
  const withPostgis = (tx: Prisma.TransactionClient) => tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}", public`);
  const client = new Proxy(rawClient, { get(target, key) {
    if (key === "$queryRaw") return (...args: unknown[]) => target.$transaction(async (tx) => { await withPostgis(tx); return Reflect.apply(tx.$queryRaw, tx, args); });
    if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel; maxWait?: number; timeout?: number }) => target.$transaction(async (tx) => { await withPostgis(tx); return work(tx); }, options);
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } });
  const legacy = { primary: { number: "011111111", info: "Original Info" }, secondary: { number: "", info: "" }, third: { number: "333333", info: "Preserved retired contact" }, fourth: { number: "", info: "" } };
  const before = await client.discovery.create({ data: { propertyName: "Synthetic Lodge", name: "Original Detail", phone: "original-source", ownerName: "Approved Owner", ownerPhone: "protected-phone", phoneContacts: legacy } });
  const call = await createCall(client, actor, before.id, { calledAt: new Date().toISOString(), direction: "OUTGOING", contactName: "Fixture", consentConfirmed: true, consentAt: new Date().toISOString(), consentNote: "Synthetic test" }, { storageKey: `${randomUUID()}.wav`, audioMime: "audio/wav", audioBytes: 1, audioSha256: "unused" });
  const text = "I am the owner, Example Owner. Owner number 9851234567 uses WhatsApp. Hotel reception 014444444 uses Viber and Signal.";
  const transcript = await saveTranscript(client, actor, before.id, call.id, { text, language: "English", expectedVersion: 0, confirmed: true });
  const result = {
    schemaVersion: 1, summary: "Synthetic contacts", facts: [{ field: "ownerContactName", value: "Example Owner", evidence: "I am the owner, Example Owner.", timestamp: null, confidence: "HIGH" }],
    contacts: [
      { number: "9851234567", role: "OWNER", info: "Owner", whatsapp: true, viber: null, otherApps: null, evidence: "Owner number 9851234567 uses WhatsApp.", timestamp: null, confidence: "HIGH" },
      { number: "014444444", role: "HOTEL", info: "reception", whatsapp: null, viber: true, otherApps: "Signal", evidence: "Hotel reception 014444444 uses Viber and Signal.", timestamp: null, confidence: "HIGH" },
    ], findings: [],
  };
  const extraction = await saveExtraction(client, actor, before.id, call.id, { transcriptId: transcript.id, result });
  const decisions = [{ field: "ownerContactName", action: "APPLY" }, { field: "contact:0", action: "APPLY", targetSlot: "ownerPrimary" }, { field: "contact:1", action: "APPLY", targetSlot: "hotelSecondary" }];
  const input = { extractionId: extraction.id, expectedDiscoveryVersion: before.updatedAt.toISOString(), decisions, confirmed: true };
  await assert.rejects(applyCallExtraction(client, actor, before.id, call.id, { ...input, confirmed: false }));
  await assert.rejects(applyCallExtraction(client, actor, before.id, call.id, { ...input, decisions: decisions.slice(0, 1) }), /every extracted/);
  assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: before.id } }), before);
  const receipt = await applyCallExtraction(client, actor, before.id, call.id, input);
  assert.equal((await applyCallExtraction(client, actor, before.id, call.id, input)).id, receipt.id);
  const saved = await client.discovery.findUniqueOrThrow({ where: { id: before.id } });
  const directory = readPhoneContacts(saved.phoneContacts, saved.phone);
  assert.equal(saved.ownerContactName, "Example Owner"); assert.equal(directory.ownerPrimary.whatsapp, true);
  assert.equal(directory.hotelSecondary.viber, true); assert.equal(directory.hotelSecondary.otherApps, "Signal");
  assert.equal(directory.ownerPrimary.viber, null); assert.equal(directory.primary.info, "Original Info");
  for (const key of ["ownerName", "ownerPhone", "name", "propertyName", "phone", "status", "fid", "finalpointFid"] as const) assert.deepEqual(saved[key], before[key]);
  const search = await listDiscoveries(client, actor, { searchMode: "phone", search: "014444444" });
  assert.ok(search.discoveries.some((row) => row.id === before.id));
  assert.equal(search.discoveries.find((row) => row.id === before.id)!.ownerContactName, "Example Owner");
  assert.equal((await listDiscoveries(client, actor, { searchMode: "text", search: "Example Owner" })).discoveries[0].id, before.id);
  await undoCallChanges(client, actor, before.id, call.id, receipt.id);
  const undone = await client.discovery.findUniqueOrThrow({ where: { id: before.id } });
  assert.equal(undone.ownerContactName, null); assert.deepEqual(undone.phoneContacts, legacy);
  // Old four-slot JSON and old receipts remain readable; grouped saves preserve Info/apps.
  const loaded = await getDiscoveryPhoneContacts(client, actor, before.id);
  const moved = structuredClone(loaded.contacts); moved.hotelPrimary = { ...moved.primary, viber: true }; moved.primary = { ...moved.secondary };
  await updateDiscoveryPhoneContacts(client, actor, before.id, { contacts: moved, expectedContacts: loaded.contacts });
  await assert.rejects(updateDiscoveryPhoneContacts(client, actor, before.id, { contacts: loaded.contacts, expectedContacts: loaded.contacts }), /changed since/);
  const grouped = await getDiscoveryPhoneContacts(client, actor, before.id);
  assert.equal(grouped.contacts.hotelPrimary.info, "Original Info"); assert.equal(grouped.contacts.hotelPrimary.viber, true);
  await updateDiscovery(client, actor, before.id, { ownerContactName: "Manual Contact Owner" });
  const manual = await client.discovery.findUniqueOrThrow({ where: { id: before.id } });
  assert.equal(manual.ownerName, "Approved Owner"); assert.equal(manual.ownerPhone, "protected-phone");
  // Regeneration is explicit, retains previous proposals, and exact retries are idempotent.
  const oldKey = process.env.GROQ_API_KEY; const oldFree = process.env.GROQ_FREE_PLAN_CONFIRMED;
  try {
    process.env.GROQ_API_KEY = "synthetic-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
    await client.contactCallExtractionRequest.updateMany({ data: { createdAt: new Date(Date.now() - 120_000), retryAt: null } });
    let sends = 0;
    const provider: typeof fetch = async () => { sends++; return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] }); };
    const request = { requestId: randomUUID(), transcriptId: transcript.id, externalProcessingConfirmed: true };
    const first = await extractCall(client, actor, before.id, call.id, request, provider);
    assert.equal(first.latest.status, "SUCCEEDED");
    const second = await extractCall(client, actor, before.id, call.id, { ...request, requestId: randomUUID() }, provider);
    assert.equal(second.latest.id, first.latest.id); assert.equal(sends, 1);
    const regenerate = { ...request, requestId: randomUUID(), regenerate: true };
    const third = await extractCall(client, actor, before.id, call.id, regenerate, provider);
    assert.equal(third.latest.status, "SUCCEEDED"); assert.notEqual(third.latest.extractionId, first.latest.extractionId);
    assert.equal((await extractCall(client, actor, before.id, call.id, regenerate, provider)).latest.id, third.latest.id);
    assert.equal(sends, 2); assert.equal(await client.contactCallExtraction.count({ where: { transcriptId: transcript.id } }), 3);
    assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: before.id } }), manual);
    // Even a provider that guesses old phone columns must yield reviewable candidates.
    const oldShapeProvider: typeof fetch = async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
      schemaVersion: 1, summary: "Phone suggestions", contacts: [], findings: [], facts: [
        { field: "primary.number", value: "9851234567", evidence: "Owner number 9851234567 uses WhatsApp.", timestamp: null, confidence: "HIGH" },
        { field: "third.number", value: "014444444", evidence: "Hotel reception 014444444 uses Viber and Signal.", timestamp: null, confidence: "HIGH" },
      ],
    }) } }] });
    const recovered = await extractCall(client, actor, before.id, call.id, { ...request, requestId: randomUUID(), regenerate: true }, oldShapeProvider);
    assert.equal(recovered.latest.status, "SUCCEEDED");
    const proposal = await client.contactCallExtraction.findUniqueOrThrow({ where: { id: recovered.latest.extractionId! } });
    const recoveredResult = proposal.result as { facts: unknown[]; contacts: { number: string; role: string }[] };
    assert.equal(recoveredResult.facts.length, 0);
    assert.deepEqual(recoveredResult.contacts.map((entry) => entry.number), ["9851234567", "014444444"]);
    assert.ok(recoveredResult.contacts.every((entry) => entry.role === "UNKNOWN"));
    assert.deepEqual(await client.discovery.findUniqueOrThrow({ where: { id: before.id } }), manual);
    const recoveredInput = { extractionId: proposal.id, expectedDiscoveryVersion: manual.updatedAt.toISOString(), confirmed: true, decisions: [
      { field: "contact:0", action: "APPLY", targetSlot: "ownerPrimary" },
      { field: "contact:1", action: "APPLY", targetSlot: "hotelSecondary" },
    ] };
    await assert.rejects(applyCallExtraction(client, actor, before.id, call.id, { ...recoveredInput, confirmed: false }));
    const applied = await applyCallExtraction(client, actor, before.id, call.id, recoveredInput);
    const callInfo = await getDiscoveryPhoneContacts(client, actor, before.id);
    assert.equal(callInfo.contacts.ownerPrimary.number, "9851234567");
    assert.equal(callInfo.contacts.hotelSecondary.number, "014444444");
    assert.equal(callInfo.contacts.third.number, "333333");
    assert.equal(callInfo.contacts.third.info, "Preserved retired contact");
    await undoCallChanges(client, actor, before.id, call.id, applied.id);
    assert.deepEqual((await client.discovery.findUniqueOrThrow({ where: { id: before.id } })).phoneContacts, manual.phoneContacts);
    console.log("PASS: mocked provider phone extraction → explicit field mapping → confirmed save → Call info read → exact Undo; retired contact preserved.");
  } finally {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = oldKey;
    if (oldFree === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = oldFree;
  }
  console.log("PASS: grouped contacts, Owner contact name, exact legacy-JSON Undo, protected ownership/source, phone/name search, stale directory saves and explicit idempotent regeneration (synthetic only).");
}

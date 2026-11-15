import assert from "node:assert/strict";
import test from "node:test";
import { applyInputSchema, compareCallFact, extractionSchema, normalizedCallValue, planCallChanges, type CallFact, type CallSnapshot } from "@/lib/contact-call-contract";
import { emptyPhoneContacts } from "@/lib/discovery-phone-contacts";
import { audioRange, detectAudio, MAX_CALL_AUDIO_BYTES } from "./audio-storage";
import { readBoundedBody } from "./request";
import { authorizeCalls, callMetadataSchema } from "./contact-calls";
import type { AuthUser } from "@/server/auth/types";
import type { ContactCandidate } from "@/lib/contact-call-contract";
import * as route from "@/app/api/discoveries/[id]/calls/[[...path]]/route";

const discovery: CallSnapshot = { name: "Test", propertyName: "Hotel One", phone: "9841234567", phoneContacts: null, address: null, details: "Original source details" };
const fact = (field: CallFact["field"], value: string): CallFact => ({ field, value, evidence: value, timestamp: null, confidence: "UNKNOWN" });
const candidate: ContactCandidate = { number: "9851234567", role: "OWNER", info: "Owner", whatsapp: true, viber: null, otherApps: null, evidence: "Owner 9851234567 WhatsApp", timestamp: null, confidence: "HIGH" };

test("contact candidates require every choice, an explicit destination, and leave absent data unchanged", () => {
  assert.throws(() => planCallChanges(discovery, [], [], [candidate]), /every extracted/);
  assert.deepEqual(planCallChanges(discovery, [], [{ field: "contact:0", action: "KEEP" }], [candidate]), []);
  assert.throws(() => planCallChanges(discovery, [], [{ field: "contact:0", action: "APPLY" }], [candidate]), /destination/);
  const changes = planCallChanges(discovery, [fact("ownerContactName", "Test Owner")], [{ field: "ownerContactName", action: "APPLY" }, { field: "contact:0", action: "APPLY", targetSlot: "ownerPrimary" }], [candidate]);
  assert.deepEqual(changes.map((change) => change.field), ["ownerContactName", "ownerPrimary.number", "ownerPrimary.info", "ownerPrimary.whatsapp"]);
  assert.equal(changes.find((change) => change.field === "ownerPrimary.whatsapp")!.after, "true");
  assert.equal(discovery.phoneContacts, null);
});

test("mapped same numbers are no-ops; conflicts, duplicates and overlapping destinations are safe", () => {
  const contacts = emptyPhoneContacts(); contacts.ownerPrimary = { number: "9851234567", info: "Owner", whatsapp: true, viber: true, otherApps: "Signal" };
  const snapshot = { ...discovery, phoneContacts: contacts };
  const decisions = [{ field: "contact:0" as const, action: "APPLY" as const, targetSlot: "ownerPrimary" as const }];
  assert.deepEqual(planCallChanges(snapshot, [], decisions, [{ ...candidate, number: "+977 985-123-4567" }]), []);
  assert.throws(() => planCallChanges(snapshot, [], decisions, [{ ...candidate, number: "9861234567" }]), /different number/);
  assert.throws(() => planCallChanges(snapshot, [], [{ ...decisions[0], targetSlot: "hotelPrimary" }], [candidate]), /already saved/);
  assert.throws(() => planCallChanges(snapshot, [fact("ownerPrimary.info", "changed")], [{ field: "ownerPrimary.info", action: "APPLY" }, ...decisions], [candidate]), /same field/);
  assert.throws(() => planCallChanges(discovery, [], [...decisions, { field: "contact:1", action: "APPLY", targetSlot: "hotelPrimary" }], [candidate, candidate]), /same number/);
  assert.deepEqual(planCallChanges(snapshot, [], decisions, [{ ...candidate, whatsapp: false }]), [{ field: "ownerPrimary.whatsapp", before: "true", after: "false" }]);
});

test("retired empty contact rows cannot receive newly mapped or alternative numbers", () => {
  for (const targetSlot of ["third", "fourth"] as const) {
    assert.throws(() => planCallChanges(discovery, [], [{ field: "contact:0", action: "APPLY", targetSlot }], [candidate]), /retired/);
    const number = fact("primary.number", candidate.number);
    assert.throws(() => planCallChanges(discovery, [number], [{ field: number.field, action: "ADD_ALTERNATIVE", targetSlot }]), /retired/);
  }
  const contacts = emptyPhoneContacts(); contacts.third.number = candidate.number;
  assert.deepEqual(planCallChanges({ ...discovery, phoneContacts: contacts }, [], [{ field: "contact:0", action: "APPLY", targetSlot: "third" }], [{ ...candidate, info: null, whatsapp: null }]), []);
});

test("comparison distinguishes equivalent, empty and conflicting values; source data is untouched", () => {
  assert.equal(compareCallFact(discovery, fact("propertyName", "  hotel   one  ")), "SAME");
  assert.equal(compareCallFact(discovery, fact("primary.number", "+977 984-123-4567")), "SAME");
  assert.equal(compareCallFact(discovery, fact("address", "Pokhara")), "EMPTY");
  assert.equal(compareCallFact(discovery, fact("propertyName", "Hotel Two")), "CONFLICT");
  assert.equal(normalizedCallValue("primary.number", "9841234567 / 9851234567"), "9841234567 / 9851234567");
  assert.equal(discovery.phoneContacts, null);
});
test("blank proposals, protected fields, unknown keys and duplicate facts are rejected", () => {
  const result = { schemaVersion: 1, summary: "", facts: [fact("address", "Pokhara")], findings: [] };
  assert.ok(extractionSchema.safeParse(result).success);
  for (const field of ["status", "ownerName", "onboardingLikelihood", "fid", "phone", "areaId", "__proto__"]) assert.equal(extractionSchema.safeParse({ ...result, facts: [{ ...fact("name", "x"), field }] }).success, false);
  assert.equal(extractionSchema.safeParse({ ...result, facts: [fact("address", " ")] }).success, false);
  assert.equal(extractionSchema.safeParse({ ...result, facts: [fact("address", "x"), fact("address", "y")] }).success, false);
  assert.equal(extractionSchema.safeParse({ ...result, unwanted: true }).success, false);
});
test("all proposed fields need an explicit decision and server confirmation", () => {
  const facts = [fact("address", "Pokhara"), fact("propertyName", "Hotel Two")];
  assert.throws(() => planCallChanges(discovery, facts, [{ field: "address", action: "APPLY" }]), /every extracted/);
  assert.deepEqual(planCallChanges(discovery, facts, [{ field: "address", action: "KEEP" }, { field: "propertyName", action: "KEEP" }]), []);
  assert.equal(applyInputSchema.safeParse({ extractionId: "00000000-0000-4000-8000-000000000001", expectedDiscoveryVersion: new Date().toISOString(), decisions: [], confirmed: false }).success, false);
});
test("identical fields produce no changes; unmentioned fields cannot be cleared", () => {
  assert.deepEqual(planCallChanges(discovery, [fact("propertyName", "hotel one")], [{ field: "propertyName", action: "APPLY" }]), []);
  assert.deepEqual(planCallChanges(discovery, [fact("address", "Pokhara")], [{ field: "address", action: "APPLY" }]), [{ field: "address", before: null, after: "Pokhara" }]);
  assert.equal(discovery.details, "Original source details");
});
test("alternative numbers use an empty slot, avoid duplicates and never overwrite the source", () => {
  const f = fact("primary.number", "9851234567");
  assert.deepEqual(planCallChanges(discovery, [f], [{ field: f.field, action: "ADD_ALTERNATIVE", targetSlot: "secondary" }]), [{ field: "secondary.number", before: "", after: "9851234567" }]);
  assert.throws(() => planCallChanges(discovery, [f], [{ field: f.field, action: "ADD_ALTERNATIVE", targetSlot: "primary" }]), /no longer empty/);
  assert.deepEqual(planCallChanges(discovery, [fact("primary.number", "+9779841234567")], [{ field: f.field, action: "ADD_ALTERNATIVE", targetSlot: "secondary" }]), []);
  assert.equal(discovery.phone, "9841234567");
});
test("conflicting destinations and info without a number fail before any writes", () => {
  assert.throws(() => planCallChanges(discovery, [fact("primary.number", "9851234567"), fact("secondary.number", "9861234567")], [{ field: "primary.number", action: "ADD_ALTERNATIVE", targetSlot: "secondary" }, { field: "secondary.number", action: "APPLY" }]), /same field/);
  assert.throws(() => planCallChanges({ ...discovery, phoneContacts: emptyPhoneContacts() }, [fact("secondary.info", "Owner")], [{ field: "secondary.info", action: "APPLY" }]), /requires a number/);
});
test("audio signatures reject disguised files and enforce limits; playback supports bounded ranges", () => {
  const wav = Buffer.alloc(44); wav.write("RIFF"); wav.write("WAVE", 8);
  assert.equal(detectAudio(wav).mime, "audio/wav");
  assert.throws(() => detectAudio(Buffer.from("<html>Not audio</html>")));
  assert.throws(() => detectAudio(Buffer.alloc(MAX_CALL_AUDIO_BYTES + 1)));
  assert.deepEqual(audioRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(audioRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(audioRange("bytes=90-", 100), { start: 90, end: 99 });
  for (const range of ["bytes=100-", "bytes=-0", "bytes=9-1", "bytes=0-1,3-5"]) assert.throws(() => audioRange(range, 100));
});
test("request size is bounded even without content-length", async () => {
  await assert.rejects(readBoundedBody(new Request("http://localhost", { method: "POST", body: "too large" }), 3), /size limit/);
});
test("consent confirmation and contact viewing permission are mandatory", () => {
  const metadata = { calledAt: new Date().toISOString(), contactName: "", direction: "OUTGOING", consentNote: "Verbal at start", consentAt: new Date().toISOString(), consentConfirmed: false };
  assert.equal(callMetadataSchema.safeParse(metadata).success, false);
  assert.equal(callMetadataSchema.safeParse({ ...metadata, consentConfirmed: true }).success, true);
  const actor: AuthUser = { id: "id", name: "Test", email: "test@example.invalid", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions: ["DISCOVERY_VIEW"] };
  assert.throws(() => authorizeCalls(actor));
  assert.doesNotThrow(() => authorizeCalls({ ...actor, permissions: ["DISCOVERY_VIEW", "CONTACT_VIEW"] }));
});
test("routes deny anonymous reads and cross-origin mutations before accessing recordings", async () => {
  const params = Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" });
  assert.equal((await route.GET(new Request("http://localhost/api/discoveries/id/calls"), { params })).status, 401);
  assert.equal((await route.POST(new Request("http://localhost/api/discoveries/id/calls", { method: "POST", headers: { origin: "https://untrusted.invalid" } }), { params })).status, 403);
});

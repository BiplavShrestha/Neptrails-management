import assert from "node:assert/strict";
import test from "node:test";
import { emptyPhoneContacts, readPhoneContacts, phoneContactsSchema, phoneContactsUpdateSchema, countPhoneContacts } from "./discovery-phone-contacts";
import { MAX_PHONE_CONTACT_BODY_BYTES, readContactsBody } from "@/app/api/discoveries/phone-contacts-request";

test("legacy numbers and Info retain their exact slots without guessing roles or apps", () => {
  const legacy = { primary: { number: "9840000001", info: "Owner · WhatsApp" }, secondary: { number: "01 5555555", info: "Reception" }, third: { number: "", info: "" }, fourth: { number: "", info: "" } };
  const upgraded = readPhoneContacts(legacy, "source");
  assert.equal(upgraded.primary.number, legacy.primary.number);
  assert.equal(upgraded.primary.info, legacy.primary.info);
  assert.equal(upgraded.primary.whatsapp, null);
  assert.equal(upgraded.ownerPrimary.number, ""); assert.equal(upgraded.hotelPrimary.number, "");
  assert.equal(countPhoneContacts(upgraded), 2);
  assert.throws(() => readPhoneContacts({ unexpected: "data" }, null), /preserve/);
  for (const extra of [{ whatsapp: true }, { viber: false }, { otherApps: "Signal" }]) assert.equal(phoneContactsSchema.safeParse({ ...emptyPhoneContacts(), ownerPrimary: { number: "", info: "", ...extra } }).success, false);
});

test("phone contacts distinguish an untouched directory from one deliberately cleared", () => {
  assert.equal(readPhoneContacts(null, " 10001 ").primary.number, "10001");
  assert.deepEqual(readPhoneContacts(null, null), emptyPhoneContacts());
  assert.deepEqual(readPhoneContacts(emptyPhoneContacts(), "10001"), emptyPhoneContacts());
  assert.equal(countPhoneContacts(emptyPhoneContacts()), 0);
  assert.equal(countPhoneContacts(readPhoneContacts(null, "10001")), 1);
});

test("eight grouped contact slots accept legacy four-slot data and bound all text", () => {
  const contacts = emptyPhoneContacts();
  assert.equal(phoneContactsSchema.safeParse(contacts).success, true);
  assert.equal(phoneContactsSchema.safeParse({ ...contacts, fifth: { number: "5", info: "" } }).success, false);
  assert.equal(phoneContactsSchema.safeParse({ primary: contacts.primary }).success, false);
  for (const contact of [
    { number: "", info: "Orphan information" }, { number: " ", info: "Orphan information" },
    { number: "1".repeat(101), info: "" }, { number: "1", info: "x".repeat(501) },
    { number: 12345, info: "" }, { number: "1", info: "", isOwner: true },
  ]) assert.equal(phoneContactsSchema.safeParse({ ...contacts, primary: contact }).success, false);
  const valid = phoneContactsSchema.parse({ ...contacts, primary: { number: " +977 (01) 123 / 456 ", info: " Reception " } });
  assert.equal(valid.primary.number, "+977 (01) 123 / 456");
  assert.equal(valid.primary.info, "Reception");
  assert.equal(phoneContactsUpdateSchema.safeParse({ contacts }).success, false);
  assert.equal(phoneContactsUpdateSchema.safeParse({ contacts, expectedContacts: contacts, fid: 10 }).success, false);
});

test("contact request reader accepts bounded JSON and rejects excessive bodies before parsing", async () => {
  const payload = { contacts: emptyPhoneContacts(), expectedContacts: emptyPhoneContacts() };
  const request = (body: string) => new Request("http://localhost", { method: "PUT", body });
  assert.deepEqual(await readContactsBody(request(JSON.stringify(payload))), payload);
  assert.equal(await readContactsBody(request("not JSON")), null);
  assert.equal(await readContactsBody(new Request("http://localhost")), null);
  await assert.rejects(readContactsBody(request(" ".repeat(MAX_PHONE_CONTACT_BODY_BYTES + 1))), /too large/);
  const full = emptyPhoneContacts();
  for (const value of Object.values(full)) { value.number = "१".repeat(100); value.info = "न".repeat(500); value.otherApps = "क".repeat(100); }
  const fullPayload = { contacts: full, expectedContacts: full };
  const serialized = JSON.stringify(fullPayload);
  assert.ok(Buffer.byteLength(serialized) > 32_768);
  assert.deepEqual(await readContactsBody(request(serialized)), fullPayload);
});

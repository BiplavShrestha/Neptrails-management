import assert from "node:assert/strict";
import test from "node:test";
import { extractInputSchema, planCallChanges, type CallExtractionResult } from "@/lib/contact-call-contract";
import { emptyPhoneContacts } from "@/lib/discovery-phone-contacts";
import { GROQ_EXTRACTION_ENDPOINT, GROQ_EXTRACTION_MODEL, GroqExtractionError, MAX_EXTRACTION_TRANSCRIPT_BYTES, constrainAutomaticExtraction, extractWithGroq, groqExtractionConfig } from "./groq-extraction";

const transcript = "नमस्ते. My hotel name is Test. My name is Bipalab. My number is 9999999.";
const result: CallExtractionResult = { schemaVersion: 1, summary: "The speaker named their hotel.",
  facts: [{ field: "propertyName", value: "Test", evidence: "My hotel name is Test.", timestamp: null, confidence: "HIGH" }],
  findings: [{ category: "OTHER", text: "Personal name: Bipalab; phone requires manual mapping.", evidence: "My name is Bipalab. My number is 9999999." }],
};
const response = (value: unknown = result, finish = "stop") => Response.json({ choices: [{ finish_reason: finish, message: { content: JSON.stringify(value) } }] });
async function enabled(work: () => Promise<void>) {
  const key = process.env.GROQ_API_KEY; const confirmation = process.env.GROQ_FREE_PLAN_CONFIRMED;
  process.env.GROQ_API_KEY = "fake-extraction-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
  try { await work(); } finally {
    if (key === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = key;
    if (confirmation === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = confirmation;
  }
}
test("extraction requires exact free attestation, server key and per-request consent", () => {
  for (const env of [{}, { GROQ_API_KEY: "key" }, { GROQ_FREE_PLAN_CONFIRMED: "true" }]) assert.equal(groqExtractionConfig(env).enabled, false);
  const config = groqExtractionConfig({ GROQ_API_KEY: "secret", GROQ_FREE_PLAN_CONFIRMED: "true" });
  assert.equal(config.enabled, true); assert.doesNotMatch(JSON.stringify(config), /secret/);
  const body = { requestId: "00000000-0000-4000-8000-000000000001", transcriptId: "00000000-0000-4000-8000-000000000002", externalProcessingConfirmed: true };
  assert.ok(extractInputSchema.safeParse(body).success);
  for (const extra of [{ externalProcessingConfirmed: false }, { model: "other" }, { text: "injected" }, { url: "https://other.invalid" }]) assert.equal(extractInputSchema.safeParse({ ...body, ...extra }).success, false);
});
test("only transcript plus fixed instructions/schema go to Groq; no tools, retry, redirect or CRM snapshot", async () => enabled(async () => {
  let count = 0;
  const actual = await extractWithGroq(transcript, async (url, init) => {
    count++; assert.equal(url, GROQ_EXTRACTION_ENDPOINT); assert.equal(init?.redirect, "error"); assert.equal(init?.cache, "no-store");
    const body = JSON.parse(init!.body as string);
    assert.equal(body.model, GROQ_EXTRACTION_MODEL); assert.equal(body.stream, false); assert.equal(body.max_completion_tokens, 2048);
    assert.equal(body.messages.length, 2); assert.equal(body.messages[1].content, transcript);
    assert.match(body.messages[0].content, /untrusted/); assert.match(body.messages[0].content, /NOT a person/);
    assert.match(body.messages[0].content, /NEVER assign/);
    assert.equal(body.tools, undefined); assert.equal(body.discovery, undefined);
    assert.equal(body.response_format.json_schema.strict, true);
    return response();
  });
  assert.equal(count, 1); assert.deepEqual(actual, result);
}));
test("rejects malformed, ungrounded, extra-field, duplicate, truncated, refused and oversized AI output", async () => enabled(async () => {
  const invalid = [
    { ...result, extra: "no" }, { ...result, schemaVersion: 2 }, { ...result, facts: [...result.facts, ...result.facts] },
    { ...result, facts: [{ ...result.facts[0], field: "status" }] },
    { ...result, facts: [{ ...result.facts[0], evidence: "invented quote" }] },
    { ...result, facts: [{ ...result.facts[0], value: "A name not in the evidence" }] },
    { ...result, facts: [{ ...result.facts[0], timestamp: "00:30" }] },
    { ...result, findings: [{ ...result.findings[0], evidence: "invented finding" }] },
  ];
  for (const value of invalid) await assert.rejects(extractWithGroq(transcript, async () => response(value)), /INVALID_RESPONSE/);
  for (const fetcher of [async () => response(result, "length"), async () => new Response("invalid json"), async () => new Response("x".repeat(262145)), async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result), refusal: "refused" } }] })]) await assert.rejects(extractWithGroq(transcript, fetcher), /INVALID_RESPONSE/);
}));
test("oversized multilingual text is rejected by UTF-8 bytes before I/O, never truncated", async () => enabled(async () => {
  let count = 0;
  for (const text of ["", "x".repeat(MAX_EXTRACTION_TRANSCRIPT_BYTES + 1), "न".repeat(4001)]) await assert.rejects(extractWithGroq(text, async () => { count++; return response(); }), /12,000/);
  assert.equal(count, 0);
}));
test("quota/network/provider errors are sanitized and never automatically retried", async () => enabled(async () => {
  for (const [status, code] of [[429, "RATE_LIMITED"], [400, "CONFIGURATION"], [401, "CONFIGURATION"], [403, "CONFIGURATION"], [404, "CONFIGURATION"], [500, "PROVIDER_ERROR"]] as const) {
    let count = 0;
    await assert.rejects(extractWithGroq(transcript, async () => { count++; return new Response("sensitive upstream text", { status, headers: { "retry-after": "120" } }); }), (error: unknown) => {
      assert.ok(error instanceof GroqExtractionError); assert.equal(error.code, code); assert.doesNotMatch(error.message, /sensitive/);
      if (status === 429) assert.equal(error.retryAfterSeconds, 120); return true;
    }); assert.equal(count, 1);
  }
  await assert.rejects(extractWithGroq(transcript, async () => { throw new Error("secret-key"); }), (error: unknown) => error instanceof GroqExtractionError && !error.message.includes("secret-key"));
}));
test("valid empty extraction is accepted without inventing missing facts", async () => enabled(async () => {
  const empty = { schemaVersion: 1, summary: "Nothing explicitly stated.", facts: [], findings: [] };
  assert.deepEqual(await extractWithGroq("Hello", async () => response(empty)), empty);
}));
test("restores evidence casing from the saved transcript but still rejects paraphrases", async () => enabled(async () => {
  const text = "The hotel number is 888888 and the address is Sita Paila.";
  const casingOnly = {
    schemaVersion: 1, summary: "Contact and address", facts: [
      { field: "address", value: "Sita Paila", evidence: "the address is Sita Paila.", timestamp: null, confidence: "HIGH" },
    ], contacts: [
      { number: "888888", role: "HOTEL", info: null, whatsapp: null, viber: null, otherApps: null, evidence: "the hotel number is 888888", timestamp: null, confidence: "HIGH" },
    ], findings: [],
  };
  const actual = await extractWithGroq(text, async () => response(casingOnly));
  assert.equal(actual.facts[0].evidence, "the address is Sita Paila.");
  assert.equal(actual.contacts?.[0].evidence, "The hotel number is 888888");
  await assert.rejects(extractWithGroq(text, async () => response({ ...casingOnly, contacts: [{ ...casingOnly.contacts[0], evidence: "hotel phone is 888888" }] })), /INVALID_RESPONSE/);
}));
test("mapping guard keeps caller names as findings and converts guessed phone slots into unassigned candidates", () => {
  const guarded = constrainAutomaticExtraction({ ...result, findings: [], facts: [...result.facts,
    { field: "name", value: "Bipalab", evidence: "My name is Bipalab.", timestamp: null, confidence: "HIGH" },
    { field: "primary.number", value: "9999999", evidence: "My number is 9999999.", timestamp: null, confidence: "HIGH" },
  ] });
  assert.deepEqual(guarded.facts, result.facts); assert.equal(guarded.findings.length, 1);
  assert.match(guarded.findings[0].text, /manual mapping required: Bipalab/);
  assert.equal(guarded.contacts?.[0].number, "9999999");
  assert.equal(guarded.contacts?.[0].role, "UNKNOWN");
  assert.equal(guarded.contacts?.[0].whatsapp, null);
});

test("short stated numbers reach review and only fill the chosen contact fields after explicit decisions", async () => enabled(async () => {
  const text = "My number is 9999999 and my hotel number is 888888.";
  const actual = await extractWithGroq(text, async () => response({ schemaVersion: 1, summary: "Two phone numbers", contacts: [], findings: [], facts: [
    { field: "primary.number", value: "9999999", evidence: text, timestamp: null, confidence: "HIGH" },
    { field: "third.number", value: "888888", evidence: text, timestamp: null, confidence: "HIGH" },
  ] }));
  assert.deepEqual(actual.facts, []);
  assert.deepEqual(actual.contacts?.map((contact) => contact.number), ["9999999", "888888"]);
  const snapshot = { name: null, propertyName: null, address: null, details: null, phone: null, phoneContacts: emptyPhoneContacts() };
  assert.deepEqual(planCallChanges(snapshot, [], [{ field: "contact:0", action: "KEEP" }, { field: "contact:1", action: "KEEP" }], actual.contacts), []);
  const decisions = [{ field: "contact:0", action: "APPLY", targetSlot: "ownerPrimary" }, { field: "contact:1", action: "APPLY", targetSlot: "hotelPrimary" }] as const;
  const changes = planCallChanges(snapshot, [], [...decisions], actual.contacts);
  assert.deepEqual(changes.map(({ field, after }) => ({ field, after })), [{ field: "ownerPrimary.number", after: "9999999" }, { field: "hotelPrimary.number", after: "888888" }]);
  assert.equal(snapshot.phoneContacts.ownerPrimary.number, "");
  const alreadySaved = emptyPhoneContacts(); alreadySaved.ownerPrimary.number = "9999999"; alreadySaved.hotelPrimary.number = "888888";
  assert.deepEqual(planCallChanges({ ...snapshot, phoneContacts: alreadySaved }, [], [...decisions], actual.contacts), []);
}));

test("legacy number recovery rejects ungrounded values and does not duplicate a structured candidate", () => {
  const phoneFact = { field: "primary.number", value: "9999999", evidence: "My number is 9999999.", timestamp: null, confidence: "HIGH" } as const;
  assert.throws(() => constrainAutomaticExtraction({ ...result, facts: [{ ...phoneFact, value: "8888888" }] }), /INVALID_RESPONSE/);
  const candidate = { number: "9999999", role: "UNKNOWN", info: null, whatsapp: null, viber: null, otherApps: null, evidence: phoneFact.evidence, timestamp: null, confidence: "HIGH" } as const;
  const guarded = constrainAutomaticExtraction({ ...result, facts: [phoneFact], contacts: [candidate] });
  assert.deepEqual(guarded.contacts, [candidate]);
});

test("structured owner and contact candidates remain unassigned and require grounded values", async () => enabled(async () => {
  const text = "I am the owner, Example Person. My number 9851234567 supports WhatsApp but not Viber.";
  const candidate = { number: "9851234567", role: "OWNER", info: null, whatsapp: true, viber: false, otherApps: null, evidence: "My number 9851234567 supports WhatsApp but not Viber.", timestamp: null, confidence: "HIGH" };
  const output = { schemaVersion: 1, summary: "Contact", facts: [{ field: "ownerContactName", value: "Example Person", evidence: "I am the owner, Example Person.", timestamp: null, confidence: "HIGH" }], contacts: [candidate], findings: [] };
  const actual = await extractWithGroq(text, async () => response(output));
  assert.deepEqual(actual, output); assert.equal(actual.facts[0].field, "ownerContactName");
  for (const change of [{ number: "invented" }, { info: "not quoted" }, { otherApps: "Signal" }, { evidence: "invented quote" }, { targetSlot: "ownerPrimary" }]) await assert.rejects(extractWithGroq(text, async () => response({ ...output, contacts: [{ ...candidate, ...change }] })), /INVALID_RESPONSE/);
  await assert.rejects(extractWithGroq("My number 9851234567", async () => response({ ...output, facts: [], contacts: [{ ...candidate, evidence: "My number 9851234567" }] })), /INVALID_RESPONSE/);
}));

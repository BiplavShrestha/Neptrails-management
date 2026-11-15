import assert from "node:assert/strict";
import test from "node:test";
import { groqTranscriptionConfig, transcribeWithGroq, GROQ_ENDPOINT, GROQ_MAX_AUDIO_BYTES, GROQ_TRANSCRIPTION_MODEL, GroqTranscriptionError } from "./groq-transcription";
import { transcribeInputSchema, transcriptInputSchema, type TranscriptionLanguage } from "@/lib/contact-call-contract";

const audio = { bytes: Buffer.from("synthetic audio fixture"), mime: "audio/wav", extension: "wav" };
async function enabled(work: () => Promise<void>) {
  const key = process.env.GROQ_API_KEY; const confirmation = process.env.GROQ_FREE_PLAN_CONFIRMED;
  process.env.GROQ_API_KEY = "not-a-real-key"; process.env.GROQ_FREE_PLAN_CONFIRMED = "true";
  try { await work(); } finally {
    if (key === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = key;
    if (confirmation === undefined) delete process.env.GROQ_FREE_PLAN_CONFIRMED; else process.env.GROQ_FREE_PLAN_CONFIRMED = confirmation;
  }
}
test("Groq stays disabled without both a server key and exact Free Plan attestation; key never leaks", () => {
  for (const env of [{}, { GROQ_API_KEY: "private" }, { GROQ_FREE_PLAN_CONFIRMED: "true" }, { GROQ_API_KEY: "private", GROQ_FREE_PLAN_CONFIRMED: "false" }, { GROQ_API_KEY: " ", GROQ_FREE_PLAN_CONFIRMED: "true" }]) assert.equal(groqTranscriptionConfig(env).enabled, false);
  const config = groqTranscriptionConfig({ GROQ_API_KEY: "secret-key", GROQ_FREE_PLAN_CONFIRMED: "true" });
  assert.equal(config.enabled, true); assert.doesNotMatch(JSON.stringify(config), /secret-key/);
});
test("server contract requires explicit external consent and disallows provider/model overrides", () => {
  const valid = { requestId: "00000000-0000-4000-8000-000000000001", expectedVersion: 0, language: "ne", externalProcessingConfirmed: true };
  assert.ok(transcribeInputSchema.safeParse(valid).success);
  assert.ok(transcribeInputSchema.safeParse({ ...valid, language: "en" }).success);
  for (const language of ["auto", "bn", "bengali", "hi", "unknown", "", undefined, null]) assert.equal(transcribeInputSchema.safeParse({ ...valid, language }).success, false);
  for (const extra of [{ externalProcessingConfirmed: false }, { model: "paid-model" }, { url: "https://untrusted.invalid" }, { language: "unknown" }, { expectedVersion: -1 }]) assert.equal(transcribeInputSchema.safeParse({ ...valid, ...extra }).success, false);
  assert.equal(transcriptInputSchema.safeParse({ text: "x", language: "ne", expectedVersion: 0, confirmed: false }).success, false);
});
test("request sends audio with explicit Nepali to fixed Groq endpoint with no redirect or retries", async () => enabled(async () => {
  let calls = 0;
  const result = await transcribeWithGroq(audio, "ne", async (url, init) => {
    calls++; assert.equal(url, GROQ_ENDPOINT); assert.equal(init?.redirect, "error"); assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer not-a-real-key");
    const form = init!.body as FormData;
    assert.deepEqual([...form.keys()], ["file", "model", "response_format", "temperature", "language"]);
    assert.equal(form.get("language"), "ne");
    assert.equal(form.get("model"), GROQ_TRANSCRIPTION_MODEL);
    assert.equal((form.get("file") as File).name, "recording.wav");
    return Response.json({ text: "नमस्ते. Hotel owner speaking.", language: "nepali", segments: [], unwanted: "ignored" });
  });
  assert.equal(calls, 1); assert.deepEqual(result, { text: "नमस्ते. Hotel owner speaking.", language: "nepali" });
}));
test("explicit English language is sent without adding identities or prompts", async () => enabled(async () => {
  await transcribeWithGroq(audio, "en", async (_url, init) => {
    const body = init?.body as FormData; assert.equal(body.get("language"), "en"); assert.equal(body.get("prompt"), null);
    return Response.json({ text: "Hello", language: "english" });
  });
}));
test("unsupported input languages never reach Groq even if the contract is bypassed", async () => enabled(async () => {
  let calls = 0;
  for (const language of ["auto", "bn", "", undefined]) {
    await assert.rejects(transcribeWithGroq(audio, language as TranscriptionLanguage, async () => { calls++; return Response.json({ text: "Must not send" }); }), /Select Nepali or English/);
  }
  assert.equal(calls, 0);
}));
test("reported language must match the selection; mismatches never trigger retries", async () => enabled(async () => {
  for (const selected of ["ne", "en"] as const) {
    for (const reported of selected === "ne" ? ["ne", "Nepali", undefined] : ["en", "English", undefined]) {
      const result = await transcribeWithGroq(audio, selected, async () => Response.json({ text: "Synthetic fixture", language: reported }));
      assert.equal(result.text, "Synthetic fixture");
    }
    for (const reported of ["bn", "bengali", selected === "ne" ? "english" : "nepali"]) {
      let calls = 0;
      await assert.rejects(transcribeWithGroq(audio, selected, async () => { calls++; return Response.json({ text: "Private wrong-language draft", language: reported }); }), (error: unknown) => error instanceof GroqTranscriptionError && error.code === "LANGUAGE_MISMATCH" && !error.message.includes("Private"));
      assert.equal(calls, 1);
    }
  }
}));
test("free quota errors are sanitized, include bounded cooldown, and never retried", async () => enabled(async () => {
  let calls = 0;
  await assert.rejects(transcribeWithGroq(audio, "ne", async () => { calls++; return new Response("secret provider content", { status: 429, headers: { "retry-after": "120" } }); }), (error: unknown) => {
    assert.ok(error instanceof GroqTranscriptionError); assert.equal(error.code, "RATE_LIMITED"); assert.equal(error.retryAfterSeconds, 120); assert.doesNotMatch(error.message, /secret provider/); return true;
  });
  assert.equal(calls, 1);
}));
test("provider failures never expose response bodies, headers or network exception messages", async () => enabled(async () => {
  for (const [status, code] of [[401, "CONFIGURATION"], [403, "CONFIGURATION"], [400, "INVALID_AUDIO"], [413, "INVALID_AUDIO"], [500, "PROVIDER_ERROR"]] as const) {
    let calls = 0;
    await assert.rejects(transcribeWithGroq(audio, "en", async () => { calls++; return new Response("sensitive-data", { status }); }), (error: unknown) => error instanceof GroqTranscriptionError && error.code === code && !error.message.includes("sensitive-data"));
    assert.equal(calls, 1);
  }
  await assert.rejects(transcribeWithGroq(audio, "en", async () => { throw new Error("secret-key sensitive-data"); }), (error: unknown) => error instanceof GroqTranscriptionError && error.code === "PROVIDER_ERROR" && !/secret-key|sensitive-data/.test(error.message));
}));
test("empty, malformed, oversized and invalid transcript responses are rejected without truncating", async () => enabled(async () => {
  for (const result of [{ text: " " }, { text: 1 }, { text: "a".repeat(150001) }, { text: "x", language: "z".repeat(101) }]) await assert.rejects(transcribeWithGroq(audio, "ne", async () => Response.json(result)), /usable transcript/);
  await assert.rejects(transcribeWithGroq(audio, "ne", async () => new Response("not json")), /usable transcript/);
  await assert.rejects(transcribeWithGroq(audio, "ne", async () => new Response("x".repeat(2_097_153))), /usable transcript/);
}));
test("oversized audio is rejected before network I/O", async () => enabled(async () => {
  let calls = 0;
  await assert.rejects(transcribeWithGroq({ ...audio, bytes: Buffer.alloc(GROQ_MAX_AUDIO_BYTES + 1) }, "ne", async () => { calls++; throw new Error("must not send"); }), /25 MB/);
  assert.equal(calls, 0);
}));

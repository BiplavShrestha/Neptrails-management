import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CallRecordingActions, ChangeTable, DeleteRecordingDialog, TranscriptText } from "./contact-calls";
import { GroqTranscriptionPanel } from "./groq-transcription-panel";
import { GroqExtractionPanel } from "./groq-extraction-panel";
import { ExtractedContactReview } from "./extracted-contact-review";
import { emptyPhoneContacts } from "@/lib/discovery-phone-contacts";
import type { CallDetail, CallListItem } from "@/lib/contact-call-contract";
import { BrowserCallRecorder, formatRecordingDuration, preferredCallRecordingMimeType } from "./browser-call-recorder";

test("browser recording starts only through an explicit control and keeps upload as a fallback", () => {
  const html = renderToStaticMarkup(<BrowserCallRecorder disabled={false} onFileReady={() => {}} onUnsavedChange={() => {}} resetToken={0} />);
  assert.match(html, /Start recording/);
  assert.match(html, /Nothing is uploaded until the form below is confirmed/);
  assert.match(html, /00:00/);
});

test("browser recording chooses only server-supported browser formats", () => {
  assert.equal(preferredCallRecordingMimeType((value) => value === "audio/ogg;codecs=opus"), "audio/ogg;codecs=opus");
  assert.equal(preferredCallRecordingMimeType(() => false), null);
  assert.equal(formatRecordingDuration(65), "01:05");
});

test("recording deletion is a separate permission-gated action and disabled while busy", () => {
  const render = (canDelete: boolean, busy = false) => renderToStaticMarkup(<CallRecordingActions selected={false} canDelete={canDelete} busy={busy} onOpen={() => {}} onDelete={() => {}} />);
  assert.doesNotMatch(render(false), /Delete recording/);
  assert.match(render(true), /Delete recording/);
  assert.match(render(true, true), /disabled=""[^>]*>Delete recording/);
});

test("recording deletion requires explicit confirmation and explains preservation and recovery", () => {
  const call = { calledAt: "2026-10-14T09:00:00Z", contactName: "<script>unsafe</script>" } as CallListItem;
  const html = renderToStaticMarkup(<DeleteRecordingDialog call={call} busy={false} error={null} onClose={() => {}} onConfirm={() => {}} />);
  for (const text of ["Delete this recording?", "Confirm deletion", "Cancel", "10 seconds", "30 days", "will not be reverted", "cannot be recalled"]) assert.ok(html.includes(text));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test("transcripts render untrusted text as escaped content, with searchable quotes", () => {
  const html = renderToStaticMarkup(<TranscriptText text={'Owner: <script>alert("x")</script>\nCall after four.'} search="after" />);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<mark>after<\/mark>/);
});

const renderGroq = (state: CallDetail["transcription"], canTranscribe = true) => renderToStaticMarkup(<GroqTranscriptionPanel state={state} version={0} audioBytes={100} canCreate={true} canTranscribe={canTranscribe} busy={false} onTranscribe={() => {}} onUseDraft={() => {}} onReload={() => {}} />);
const configuration = { enabled: true, reason: "Free Plan confirmed", model: "whisper-large-v3", maxAudioBytes: 25_000_000 };
test("Groq control starts with unchecked external consent and disabled send button", () => {
  const html = renderGroq({ config: configuration, latest: null });
  assert.match(html, /Free Plan only/); assert.match(html, /cannot independently verify/);
  assert.doesNotMatch(html, /checked=""/); assert.match(html, /disabled=""[^>]*>Confirm and transcribe/);
  assert.doesNotMatch(renderGroq({ config: configuration, latest: null }, false), /Confirm and transcribe/);
});
test("Groq offers only Nepali and English and defaults new recordings to Nepali", () => {
  const html = renderGroq({ config: configuration, latest: null });
  assert.match(html, /<option value="ne" selected="">Nepali<\/option>/);
  assert.match(html, /<option value="en">English<\/option>/);
  assert.equal((html.match(/<option /g) ?? []).length, 2);
  assert.doesNotMatch(html, /value="auto"|Bengali|Auto-detect/);
  assert.match(html, /for mixed speech, choose the main language/);
});
test("Groq output is an escaped, unreviewed draft and never presented as saved contact data", () => {
  const html = renderGroq({ config: configuration, latest: {
    id: "draft", baseVersion: 0, requestedLanguage: "auto", model: "whisper-large-v3", status: "SUCCEEDED", text: "<script>unsafe</script>", language: "nepali", errorCode: null,
    retryAt: null, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), acceptedTranscriptId: null,
  } });
  assert.match(html, /human review required/); assert.match(html, /Load draft into transcript review/);
  assert.match(html, /Transcribe again in Nepali/);
  assert.match(html, /Earlier drafts and saved transcripts will be preserved/);
  assert.doesNotMatch(html, /checked=""/);
  assert.doesNotMatch(html, /<script>/); assert.match(html, /&lt;script&gt;/);
});
test("existing explicit-language drafts retain their language and do not offer duplicate submission", () => {
  for (const language of ["en", "ne"]) {
    const html = renderGroq({ config: configuration, latest: {
      id: "draft", baseVersion: 0, requestedLanguage: language, model: "whisper-large-v3", status: "SUCCEEDED", text: "Synthetic draft", language, errorCode: null,
      retryAt: null, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), acceptedTranscriptId: null,
    } });
    assert.match(html, new RegExp(`<option value="${language}" selected="">`));
    assert.match(html, /A draft already exists for this language/);
    assert.doesNotMatch(html, /Transcribe again in/);
    assert.match(html, /disabled=""[^>]*>Confirm and transcribe/);
  }
});
test("wrong-language responses show actionable manual retry guidance", () => {
  const html = renderGroq({ config: configuration, latest: {
    id: "failed", baseVersion: 0, requestedLanguage: "ne", model: "whisper-large-v3", status: "FAILED", text: null, language: null, errorCode: "LANGUAGE_MISMATCH",
    retryAt: null, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), acceptedTranscriptId: null,
  } });
  assert.match(html, /No draft was saved/);
  assert.match(html, /Choose Nepali or English to match the recording/);
  assert.match(html, /disabled=""[^>]*>Retry manually with Groq/);
  assert.doesNotMatch(html, /Load draft into transcript review/);
});
test("confirmation shows the specific before and after values, including empty fields", () => {
  const html = renderToStaticMarkup(<ChangeTable changes={[{ field: "address", before: null, after: "Pokhara" }, { field: "propertyName", before: "Old", after: "New" }]} />);
  for (const expected of ["Before", "Applied value", "Empty", "Pokhara", "Old", "New"]) assert.ok(html.includes(expected));
});

const extractionConfig = { enabled: true, reason: "Free Plan confirmed", model: "text-model", maxTranscriptBytes: 12000 };
test("contact mapping defaults to skip and shows evidence, destination and app details", () => {
  const directory = emptyPhoneContacts(); directory.hotelPrimary.number = "014444444";
  const html = renderToStaticMarkup(<ExtractedContactReview contacts={[{ number: "9851234567", role: "OWNER", info: "<script>owner</script>", whatsapp: true, viber: null, otherApps: null, evidence: "Owner number 9851234567 WhatsApp", timestamp: null, confidence: "HIGH" }]} discovery={{ name: null, propertyName: null, address: null, details: null, phone: null, phoneContacts: directory }} decisions={[{ field: "contact:0", action: "KEEP" }]} disabled={false} onDecision={() => {}} />);
  assert.match(html, /selected=""[^>]*>Keep existing/);
  assert.match(html, /Owner · Primary/); assert.match(html, /Hotel · Secondary/);
  assert.doesNotMatch(html, /Other 3|Other 4|value="third"|value="fourth"/);
  assert.match(html, /Confirm and apply to fill Contact numbers above/);
  assert.match(html, /disabled=""[^>]*>Hotel · Primary/);
  assert.match(html, /WhatsApp: yes/); assert.match(html, /Viber: not stated/);
  assert.match(html, /&lt;script&gt;/); assert.doesNotMatch(html, /<script>/);
});

test("an existing retired contact remains a same-number review destination, not an empty new slot", () => {
  const directory = emptyPhoneContacts(); directory.third.number = "9999999";
  const html = renderToStaticMarkup(<ExtractedContactReview contacts={[{ number: "9999999", role: "UNKNOWN", info: null, whatsapp: null, viber: null, otherApps: null, evidence: "My number is 9999999", timestamp: null, confidence: "UNKNOWN" }]} discovery={{ name: null, propertyName: null, address: null, details: null, phone: null, phoneContacts: directory }} decisions={[{ field: "contact:0", action: "KEEP" }]} disabled={false} onDecision={() => {}} />);
  assert.match(html, /value="third"[^>]*>Other 3[^<]*same number/);
  assert.doesNotMatch(html, /value="fourth"/);
  assert.match(html, /disabled=""[^>]*>Owner · Primary/);
});
const renderExtraction = (state: CallDetail["automaticExtraction"], canExtract = true, transcriptBytes = 100) => renderToStaticMarkup(<GroqExtractionPanel state={state} version={1} transcriptBytes={transcriptBytes} canExtract={canExtract} busy={false} onExtract={() => {}} onReload={() => {}} />);
test("automatic extraction requires fresh unchecked consent and export permission", () => {
  const html = renderExtraction({ config: extractionConfig, latest: null });
  assert.match(html, /No copy-and-paste needed/); assert.match(html, /existing contact values are not sent/);
  assert.match(html, /disabled=""[^>]*>Extract information/); assert.doesNotMatch(html, /checked=""/);
  assert.doesNotMatch(renderExtraction({ config: extractionConfig, latest: null }, false), /<button/);
  assert.match(renderExtraction({ config: extractionConfig, latest: null }, true, 12001), /will not be silently shortened/);
});
test("successful extraction offers review and requires fresh consent before explicit re-extraction", () => {
  const html = renderExtraction({ config: extractionConfig, latest: { id: "request", transcriptId: "transcript", model: "text-model", status: "SUCCEEDED", errorCode: null, retryAt: null, createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), extractionId: "extraction" } });
  assert.match(html, /Nothing is automatically applied/); assert.match(html, /Reload extraction status/);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /disabled=""[^>]*>Extract again with contact mapping/);
  assert.match(html, /previous results and applied changes remain in history/);
});

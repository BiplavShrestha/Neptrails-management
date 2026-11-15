"use client";

import { useEffect, useState } from "react";
import type { CallDetail, CallTranscriptionView, TranscriptionLanguage } from "@/lib/contact-call-contract";
import { inputClassName, primaryButtonClassName, secondaryButtonClassName } from "./management-shared";

export function GroqTranscriptionPanel({ state, version, audioBytes, canTranscribe, canCreate, busy, onTranscribe, onUseDraft, onReload }: {
  state: CallDetail["transcription"]; version: number; audioBytes: number;
  canTranscribe: boolean; canCreate: boolean; busy: boolean;
  onTranscribe: (language: TranscriptionLanguage) => void;
  onUseDraft: (draft: CallTranscriptionView) => void; onReload: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [language, setLanguage] = useState<TranscriptionLanguage>(state.latest?.requestedLanguage === "en" ? "en" : "ne");
  const [now, setNow] = useState(() => Date.now());
  const job = state.latest;
  useEffect(() => {
    if (job?.status !== "PROCESSING" && !job?.retryAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job?.status, job?.retryAt]);
  const expired = job?.status === "PROCESSING" && Date.parse(job.expiresAt) <= now;
  const processing = job?.status === "PROCESSING" && !expired;
  const currentDraft = job?.status === "SUCCEEDED" && !job.acceptedTranscriptId && job.baseVersion === version;
  const matchingDraft = currentDraft && job.requestedLanguage === language;
  const cooldown = job?.retryAt && Date.parse(job.retryAt) > now;
  const tooLarge = audioBytes > state.config.maxAudioBytes;
  return <div className="mt-5 space-y-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/50 p-4" aria-label="Groq free-plan transcription">
    <h4 className="font-semibold text-slate-900 dark:text-slate-100">Transcribe with Groq · Free Plan only</h4>
    <p className="text-sm text-slate-600 dark:text-slate-400">This sends the recording to Groq and creates a draft. Review it before saving. No contact fields change. No automatic retries or paid fallback.</p>
    <p className="text-xs text-slate-600 dark:text-slate-400">{state.config.reason} The app cannot independently verify your Groq billing plan.</p>
    {tooLarge ? <p className="text-sm text-amber-900 dark:text-amber-200">This recording exceeds the 25 MB API limit. Keep the original and use manual transcription, or upload a shorter recording.</p> : null}
    {!canTranscribe ? <p className="text-sm text-slate-600 dark:text-slate-400">Contact create and Export Data permissions are required to send audio externally.</p> : null}
    {canTranscribe ? <>
      <label className="block text-sm font-medium">Recording language<select className={inputClassName} value={language} disabled={busy || processing} onChange={(event) => setLanguage(event.target.value as TranscriptionLanguage)}><option value="ne">Nepali</option><option value="en">English</option></select></label>
      <p className="text-sm text-slate-600 dark:text-slate-400">Only Nepali and English are supported. Select the language spoken in the recording; for mixed speech, choose the main language. This converts speech to text; it does not translate between languages.</p>
      {currentDraft ? <p className="text-sm text-slate-600 dark:text-slate-400">{matchingDraft ? "A draft already exists for this language. Review it below, or choose the other language if the recording was transcribed incorrectly." : "You can transcribe this recording again in the selected language. Earlier drafts and saved transcripts will be preserved."}</p> : null}
      <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={confirmed} disabled={busy || processing} onChange={(event) => setConfirmed(event.target.checked)} />I confirm permission to send this recording to Groq for transcription.</label>
      <button className={primaryButtonClassName} type="button" disabled={busy || processing || Boolean(cooldown) || !state.config.enabled || tooLarge || !confirmed || Boolean(matchingDraft)} onClick={() => { onTranscribe(language); setConfirmed(false); }}>{busy || processing ? "Processing recording…" : currentDraft && !matchingDraft ? `Transcribe again in ${language === "ne" ? "Nepali" : "English"}` : job?.status === "FAILED" || expired ? "Retry manually with Groq" : "Confirm and transcribe"}</button>
    </> : null}
    {processing ? <p className="text-sm" role="status">Transcription is in progress. Reload to check its saved status; reloading does not submit another request.</p> : null}
    {expired ? <p className="text-sm text-amber-900 dark:text-amber-200">The request did not finish in time. It was not automatically retried. Groq may already have processed it; retry only if needed.</p> : null}
    {job?.status === "FAILED" ? <p className="text-sm text-amber-900 dark:text-amber-200" role="alert">{job.errorCode === "RATE_LIMITED" ? "Groq free quota reached. No paid fallback was used." : job.errorCode === "CONFIGURATION" ? "Check the server API key, Groq Free Plan and model permissions." : job.errorCode === "INVALID_AUDIO" ? "Groq could not process this recording. Check its format and length." : job.errorCode === "LANGUAGE_MISMATCH" ? "Groq returned a different language from the one selected. No draft was saved. Choose Nepali or English to match the recording, then retry manually." : job.errorCode === "TIMEOUT" ? "Groq timed out. It may already have processed the recording; there was no automatic retry." : "Transcription did not produce a usable draft. Listen to the recording before retrying."}{job.retryAt ? ` Retry after ${new Date(job.retryAt).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" })} (Nepal time).` : ""}</p> : null}
    {job?.status === "SUCCEEDED" ? <>
      <p className="text-sm font-medium">{job.acceptedTranscriptId ? "This draft has been reviewed and saved." : job.baseVersion !== version ? "A newer transcript exists. This earlier draft cannot replace it." : "Draft ready · human review required"}</p>
      <details><summary className="cursor-pointer text-sm font-semibold">View original Groq draft</summary><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">{job.text}</pre></details>
      <p className="text-xs text-slate-600 dark:text-slate-400">Whisper does not identify speakers here. Check names, phone numbers, omissions and Nepali/English wording against the audio; do not invent labels or timestamps.</p>
      {currentDraft && canCreate ? <button type="button" className={secondaryButtonClassName} disabled={busy} onClick={() => onUseDraft(job)}>Load draft into transcript review</button> : null}
    </> : null}
    {job ? <button type="button" className={secondaryButtonClassName} disabled={busy} onClick={onReload}>Reload transcription status</button> : null}
  </div>;
}

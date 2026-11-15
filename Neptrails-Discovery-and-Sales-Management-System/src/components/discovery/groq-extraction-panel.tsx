"use client";

import { useEffect, useState } from "react";
import type { CallDetail } from "@/lib/contact-call-contract";
import { DISCOVERY_FIELD_LABELS } from "@/lib/discovery-fields";
import { primaryButtonClassName, secondaryButtonClassName } from "./management-shared";

const errors: Record<string, string> = {
  RATE_LIMITED: "Groq's free quota is reached. Wait before trying again; no paid fallback was used.",
  CONFIGURATION: "Groq rejected this request. Check the server key, Free Plan and text-model permissions.",
  INVALID_RESPONSE: "The AI result failed format or transcript-evidence checks, or was incomplete. No suggestions were imported. Review the transcript before retrying.",
  TIMEOUT: "Groq timed out. It may have processed the text already; no automatic retry was made.",
  TRANSCRIPT_CHANGED: "The transcript was corrected. Extract from the latest saved revision.",
  RECORDING_DELETED: "This extraction was cancelled when the recording or Discovery was deleted.",
  REQUEST_CHANGED: "The recording, permissions or suggestions changed during extraction. Reload before trying again.",
};

export function GroqExtractionPanel({ state, version, transcriptBytes, canExtract, busy, onExtract, onReload }: {
  state: CallDetail["automaticExtraction"]; version: number; transcriptBytes: number;
  canExtract: boolean; busy: boolean; onExtract: (regenerate?: boolean) => void; onReload: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const job = state.latest;
  useEffect(() => {
    if (job?.status !== "PROCESSING" && !job?.retryAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job?.status, job?.retryAt]);
  const expired = job?.status === "PROCESSING" && Date.parse(job.expiresAt) <= now;
  const processing = job?.status === "PROCESSING" && !expired;
  const succeeded = job?.status === "SUCCEEDED";
  const cooldown = Boolean(job?.retryAt && Date.parse(job.retryAt) > now);
  const tooLong = transcriptBytes > state.config.maxTranscriptBytes;
  return <div className="mt-5 space-y-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/50 p-4" aria-label="Groq free-plan extraction">
    <h4 className="font-semibold text-slate-900 dark:text-slate-100">Extract information · Groq Free Plan only</h4>
    <p className="text-sm text-slate-600 dark:text-slate-400">Send saved transcript v{version} to Groq to prepare suggestions automatically. No copy-and-paste needed. Your existing contact values are not sent, and no contact fields change until you review and confirm.</p>
    <p className="text-sm text-slate-600 dark:text-slate-400">{DISCOVERY_FIELD_LABELS.propertyName}, explicitly identified {DISCOVERY_FIELD_LABELS.ownerContactName}, {DISCOVERY_FIELD_LABELS.address} and {DISCOVERY_FIELD_LABELS.details} can become field suggestions. {DISCOVERY_FIELD_LABELS.ownerContactName} is contact identity only, not approved ownership. You choose the destination for each extracted number and review its Info and messaging apps.</p>
    <p className="text-xs text-slate-600 dark:text-slate-400">{state.config.reason} The app cannot independently verify your Groq billing plan. No automatic retries or paid fallback.</p>
    {tooLong ? <p className="text-sm text-amber-900 dark:text-amber-200">This transcript exceeds the {state.config.maxTranscriptBytes.toLocaleString("en")} UTF-8 byte limit for this first version. Use manual import below; the full text is preserved and will not be silently shortened.</p> : null}
    {!canExtract ? <p className="text-sm text-slate-600 dark:text-slate-400">Contact create and Export Data permissions are required to send text externally.</p> : null}
    {canExtract ? <>
      <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={confirmed} disabled={busy || processing} onChange={(event) => setConfirmed(event.target.checked)} />I confirm permission to send this saved transcript to Groq for information extraction.</label>
      <button type="button" className={primaryButtonClassName} disabled={busy || processing || cooldown || !state.config.enabled || tooLong || !confirmed} onClick={() => { setConfirmed(false); onExtract(succeeded); }}>{busy || processing ? "Extracting information…" : succeeded ? "Extract again with contact mapping" : job?.status === "FAILED" || expired ? "Retry extraction manually" : "Extract information"}</button>
    </> : null}
    {processing ? <p className="text-sm" role="status">Extraction is in progress. Reload status to check; reloading does not send the text again.</p> : null}
    {expired ? <p className="text-sm text-amber-900 dark:text-amber-200" role="alert">The request did not finish in time. Reload status before deciding whether to retry manually.</p> : null}
    {job?.status === "FAILED" ? <p className="text-sm text-amber-900 dark:text-amber-200" role="alert">{errors[job.errorCode ?? ""] ?? "Extraction did not finish. No contact fields changed. You can reload status or retry manually."}{job.retryAt ? ` Retry after ${new Date(job.retryAt).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" })} (Nepal time).` : ""}</p> : null}
    {succeeded ? <p className="text-sm font-medium" role="status">Review the latest suggestions below. Extract again creates a new proposal and sends the transcript again; previous results and applied changes remain in history. Nothing is automatically applied.</p> : null}
    {job ? <button type="button" className={secondaryButtonClassName} disabled={busy} onClick={onReload}>Reload extraction status</button> : null}
  </div>;
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CALL_FIELD_LABELS, CONTACT_REVIEW_KEYS, EXTRACTION_PROMPT, callFieldValue, compareCallFact, extractionSchema, planCallChanges,
  type CallChange, type CallChangeSetView, type CallDecision, type CallDetail, type CallListItem, type TranscriptionLanguage,
} from "@/lib/contact-call-contract";
import { GroqTranscriptionPanel } from "./groq-transcription-panel";
import { GroqExtractionPanel } from "./groq-extraction-panel";
import { ExtractedContactReview } from "./extracted-contact-review";
import { announceDeletionUndo, type DeletionApiResponse } from "@/components/deletion/deletion-undo";
import { PHONE_CONTACT_SLOTS, ACTIVE_PHONE_CONTACT_SLOTS } from "@/lib/discovery-phone-contacts";
import { discoveryPageHref } from "@/lib/discovery-list-state";
import { getErrorMessage, InlineError, inputClassName, ManagementDialog, primaryButtonClassName, requestJson, secondaryButtonClassName } from "./management-shared";
import { BrowserCallRecorder } from "./browser-call-recorder";

const panel = "rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm";
const label = "block text-sm font-medium text-slate-800 dark:text-slate-200";
const formatDate = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" });
const localNow = () => new Date(Date.now() + 345 * 60_000).toISOString().slice(0, 16);
const toIso = (value: string) => new Date(`${value}:00+05:45`).toISOString();

export function ContactCalls({ discoveryId, listHref, permissions, actorId, onDataChanged }: {
  discoveryId: string; listHref: string; permissions: readonly string[]; actorId: string; onDataChanged: () => void;
}) {
  const canCreate = permissions.includes("CONTACT_CREATE");
  const canDelete = permissions.includes("CONTACT_DELETE");
  const canApply = canCreate && permissions.includes("DISCOVERY_EDIT");
  const canRecover = canApply && permissions.includes("DELETED_ITEMS_RESTORE");
  const canExport = permissions.includes("EXPORT_DATA");
  const endpoint = `/api/discoveries/${discoveryId}/calls`;
  const [calls, setCalls] = useState<CallListItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [callId, setCallId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CallDetail | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CallListItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState<File | null>(null);
  const [hasUnsavedRecording, setHasUnsavedRecording] = useState(false);
  const [recorderResetToken, setRecorderResetToken] = useState(0);
  const [transcriptText, setTranscriptText] = useState("");
  const [language, setLanguage] = useState("Nepali / English");
  const [transcriptConfirmed, setTranscriptConfirmed] = useState(false);
  const [sourceTranscriptionId, setSourceTranscriptionId] = useState<string | null>(null);
  const transcriptEditor = useRef<HTMLDetailsElement>(null);
  const [jsonText, setJsonText] = useState("");
  const [decisions, setDecisions] = useState<CallDecision[]>([]);
  const [confirmChanges, setConfirmChanges] = useState<CallChange[] | null>(null);
  const [revertTarget, setRevertTarget] = useState<string | null>(null);
  const [undoReceipt, setUndoReceipt] = useState<CallChangeSetView | null>(null);
  const [search, setSearch] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const transcript = detail?.transcripts[0];
  const extraction = detail?.extractions.find((e) => e.transcriptId === transcript?.id);

  useEffect(() => {
    const controller = new AbortController();
    async function loadCalls() {
    setLoading(true);
    await requestJson<{ calls: CallListItem[]; hasMore: boolean }>(`${endpoint}?page=${page}`, { signal: controller.signal, cache: "no-store" })
      .then((result) => { if (!controller.signal.aborted) { setCalls(result.calls); setHasMore(result.hasMore); } })
      .catch((failure) => { if (!controller.signal.aborted) setError(getErrorMessage(failure, "Unable to load calls.")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    void loadCalls();
    return () => controller.abort();
  }, [endpoint, page, revision]);

  useEffect(() => {
    if (!callId) return;
    const controller = new AbortController();
    async function loadDetail() {
    setDetail(null); setConfirmChanges(null); setRevertTarget(null); setDetailLoading(true); setError(null);
    await requestJson<CallDetail>(`${endpoint}/${callId}`, { signal: controller.signal, cache: "no-store" })
      .then((result) => {
        if (controller.signal.aborted) return;
        setDetail(result); setTranscriptText(""); setTranscriptConfirmed(false); setSourceTranscriptionId(null); setJsonText(""); setSearch("");
        const latest = result.extractions.find((e) => e.transcriptId === result.transcripts[0]?.id);
        setDecisions(latest ? [...latest.result.facts.map((f): CallDecision => ({ field: f.field, action: "KEEP" })), ...(latest.result.contacts ?? []).map((_, index): CallDecision => ({ field: CONTACT_REVIEW_KEYS[index], action: "KEEP" }))] : []);
        const receipt = result.extractions.map((e) => e.changeSet).find((c) => c && !c.revertedAt && c.appliedBy.id === actorId && Date.parse(c.undoUntil) > Date.now());
        if (receipt) setUndoReceipt(receipt);
      }).catch((failure) => { if (!controller.signal.aborted) setError(getErrorMessage(failure, "Unable to load conversation.")); })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    }
    void loadDetail();
    return () => controller.abort();
  }, [endpoint, callId, revision, actorId]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try { await action(); } catch (failure) { setError(getErrorMessage(failure, "Unable to save call information.")); }
    finally { setBusy(false); }
  }
  const refresh = () => setRevision((v) => v + 1);
  function post<T>(action: string, body: unknown) {
    return requestJson<T>(`${endpoint}/${callId}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  async function deleteRecording() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    await run(async () => {
      const result = await requestJson<DeletionApiResponse>(`${endpoint}/${target.id}`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }),
      });
      if (callId === target.id) {
        audio.current?.pause(); setCallId(null); setDetail(null); setDetailLoading(false);
        setUndoReceipt(null); setTranscriptText(""); setSourceTranscriptionId(null);
      }
      setCalls((current) => current.filter((call) => call.id !== target.id));
      setDeleteTarget(null);
      if (calls.length === 1 && page > 1) setPage(page - 1);
      refresh();
      announceDeletionUndo({ deletionRecordId: result.deletion.deletionRecordId, label: result.deletion.displayName, undoUntil: result.deletion.undoUntil });
      setNotice("Recording moved to Deleted Items. Undo is available for 10 seconds; authorized recovery is available for 30 days. Existing contact data is unchanged.");
    });
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    await run(async () => {
      const selectedAudio = recordedAudio ?? values.get("audio");
      if (!(selectedAudio instanceof File) || selectedAudio.size === 0) throw new Error("Record the call or choose an audio file before uploading.");
      if (selectedAudio.size > 30 * 1024 * 1024) throw new Error("The recording is larger than 30 MiB.");
      const metadata = { calledAt: toIso(String(values.get("calledAt"))), contactName: String(values.get("contactName")), direction: values.get("direction"), consentConfirmed: values.get("consent") === "on", consentNote: String(values.get("consentNote")), consentAt: toIso(String(values.get("consentAt"))) };
      const extension = selectedAudio.name.split(".").at(-1)?.toLowerCase();
      if (!extension || !["mp3", "wav", "m4a", "ogg", "webm"].includes(extension)) throw new Error("Use a WAV, MP3, M4A, Ogg or Opus WebM recording.");
      const prepared = await requestJson<{ provider: "local" | "supabase" | "r2"; storageKey?: string; signedUrl?: string }>(`${endpoint}/upload/prepare`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ metadata, fileSize: selectedAudio.size, extension }),
      });
      let result: { id: string };
      if (prepared.provider !== "local" && prepared.storageKey && prepared.signedUrl) {
        const contentTypeByExtension: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", webm: "audio/webm" };
        const uploaded = await fetch(prepared.signedUrl, { method: "PUT", headers: { "Content-Type": contentTypeByExtension[extension], ...(prepared.provider === "r2" ? { "If-None-Match": "*" } : {}) }, body: selectedAudio });
        if (!uploaded.ok) throw new Error("The private recording upload did not complete. You can retry the upload.");
        result = await requestJson<{ id: string }>(`${endpoint}/upload/finalize`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ metadata, storageKey: prepared.storageKey }),
        });
      } else {
        const payload = new FormData(); payload.set("audio", selectedAudio); payload.set("metadata", JSON.stringify(metadata));
        result = await requestJson<{ id: string }>(endpoint, { method: "POST", body: payload });
      }
      setCallId(result.id); setUploadOpen(false); setRecordedAudio(null); setRecorderResetToken((current) => current + 1); setPage(1); refresh();
      setNotice("Recording uploaded. You can request Groq free-plan transcription or add a transcript manually.");
    });
  }
  async function addTranscript(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); await run(async () => {
      await post("transcripts", { text: transcriptText, language, expectedVersion: transcript?.version ?? 0, confirmed: transcriptConfirmed, ...(sourceTranscriptionId ? { sourceTranscriptionId } : {}) });
      refresh(); setNotice("Transcript revision saved. You can now click Extract information or import suggestions manually.");
    });
  }
  async function transcribe(recordingLanguage: TranscriptionLanguage) {
    await run(async () => {
      const result = await post<CallDetail["transcription"]>("transcribe", { requestId: crypto.randomUUID(), expectedVersion: transcript?.version ?? 0, language: recordingLanguage, externalProcessingConfirmed: true });
      refresh();
      setNotice(result.latest?.status === "SUCCEEDED" ? "Groq draft is ready. Load it into transcript review, check the audio, then confirm saving." : "The transcription status is saved below. No contact information changed.");
    });
  }
  async function extractInformation(regenerate = false) {
    if (!transcript) return;
    await run(async () => {
      const result = await post<CallDetail["automaticExtraction"]>("extract", { requestId: crypto.randomUUID(), transcriptId: transcript.id, externalProcessingConfirmed: true, regenerate });
      refresh();
      setNotice(result.latest?.status === "SUCCEEDED" ? "Suggestions are ready below. Review each one and confirm any changes. Contact information has not changed." : "Extraction status is saved below. Contact information has not changed.");
    });
  }
  async function importExtraction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); await run(async () => {
      let raw: unknown; try { raw = JSON.parse(jsonText); } catch { throw new Error("Paste the JSON object only, without Markdown code fences."); }
      const parsed = extractionSchema.safeParse(raw);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid extraction format.");
      await post("extractions", { transcriptId: transcript?.id, result: parsed.data });
      refresh(); setNotice("Suggestions imported. Discovery information has not changed.");
    });
  }
  function prepareConfirmation() {
    if (!detail || !extraction) return;
    try { setConfirmChanges(planCallChanges(detail.discovery, extraction.result.facts, decisions, extraction.result.contacts)); setError(null); }
    catch (failure) { setError(getErrorMessage(failure, "Check your decisions.")); }
  }
  async function apply() {
    if (!detail || !extraction || confirmChanges === null) return;
    await run(async () => {
      const receipt = await post<CallChangeSetView>("apply", { extractionId: extraction.id, expectedDiscoveryVersion: detail.discovery.updatedAt, decisions, confirmed: true });
      setConfirmChanges(null); setUndoReceipt(receipt.changes.length ? receipt : null); refresh();
      if (receipt.changes.length) onDataChanged();
      setNotice(receipt.changes.length ? `${receipt.changes.length} field changes applied. The review history is saved below.` : "Review saved. No Discovery fields were changed.");
    });
  }
  async function undo(changeSetId: string) {
    await run(async () => {
      await post("undo", { changeSetId, confirmed: true });
      setUndoReceipt(null); setRevertTarget(null); refresh(); onDataChanged();
      setNotice("The batch was reverted. Its transcript and review history are preserved.");
    });
  }
  async function copyPrompt() {
    await run(async () => {
      await navigator.clipboard.writeText(EXTRACTION_PROMPT + (canExport && transcript ? `\n\nCALL DATE (Asia/Kathmandu): ${formatDate(detail!.call.calledAt)}\nTRANSCRIPT:\n${transcript.text}` : ""));
      setNotice(canExport ? "Prompt and transcript copied for manual AI extraction." : "Extraction format copied. Transcript export requires Export Data permission.");
    });
  }
  function seek(timestamp: string) {
    const seconds = timestamp.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
    if (audio.current) { audio.current.currentTime = seconds; audio.current.focus(); }
  }

  function toggleUpload() {
    if (uploadOpen && hasUnsavedRecording && !window.confirm("Discard this unsaved browser recording and close the form?")) return;
    if (uploadOpen) {
      setRecordedAudio(null);
      setRecorderResetToken((current) => current + 1);
    }
    setUploadOpen((current) => !current);
  }

  return <section id="call-recordings" className="mt-8 space-y-6 scroll-mt-6" aria-label="Call recordings and conversations">
    <div className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Recordings & conversations</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Record here or upload an audio file, add the full transcript, then review extracted information. Every field change needs your confirmation.</p></div>{canCreate ? <button className={primaryButtonClassName} disabled={busy} onClick={toggleUpload} type="button">{uploadOpen ? "Close recording form" : "Record or upload"}</button> : null}</div>
      {uploadOpen && canCreate ? <form className="mt-6 space-y-4 border-t border-slate-200 dark:border-slate-800 pt-6" onSubmit={upload}>
        <BrowserCallRecorder disabled={busy} onFileReady={setRecordedAudio} onUnsavedChange={setHasUnsavedRecording} resetToken={recorderResetToken} />
        <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-slate-400"><span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" /><span>or upload an existing file</span><span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Call date and time (Nepal)<input className={inputClassName} defaultValue={localNow()} name="calledAt" required type="datetime-local" /></label>
          <label className={label}>Contact person<input className={inputClassName} name="contactName" maxLength={500} /></label>
          <label className={label}>Direction<select className={inputClassName} name="direction"><option value="OUTGOING">Outgoing</option><option value="INCOMING">Incoming</option></select></label>
          <label className={label}>Audio file · up to 30 MiB<input className={inputClassName} disabled={Boolean(recordedAudio)} name="audio" type="file" accept=".mp3,.wav,.m4a,.ogg,.webm" required={!recordedAudio} />{recordedAudio ? <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">The reviewed browser recording above will be uploaded.</span> : null}</label>
          <label className={label}>Consent date and time (Nepal)<input className={inputClassName} defaultValue={localNow()} name="consentAt" required type="datetime-local" /></label>
          <label className={label}>How consent was recorded<input className={inputClassName} name="consentNote" placeholder="e.g. Verbal agreement at the start of the call" required maxLength={1000} /></label>
        </div>
        <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" name="consent" required />I confirm the participant agreed to recording and AI processing.</label>
        <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Uploading…" : "Confirm and upload"}</button>
      </form> : null}
      {loading ? <p role="status" className="mt-5 text-sm text-slate-500 dark:text-slate-400">Loading calls…</p> : calls.length ? <div className="mt-5 overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="sr-only">Call history, in Nepal time</caption><thead className="border-b text-xs text-slate-500 dark:text-slate-400"><tr><th className="py-3 pr-4">Date · Nepal</th><th className="pr-4">Contact</th><th className="pr-4">Recorded by</th><th className="pr-4">Progress</th><th>Actions</th></tr></thead><tbody>{calls.map((call) => <tr className="border-b border-slate-100 dark:border-slate-800" key={call.id}><td className="py-4 pr-4 whitespace-nowrap">{formatDate(call.calledAt)}<span className="block text-xs text-slate-500 dark:text-slate-400">{call.direction.toLowerCase()} · {(call.audioBytes / 1024 / 1024).toFixed(1)} MiB</span></td><td className="pr-4">{call.contactName || "Not specified"}</td><td className="pr-4">{call.createdBy.name}</td><td className="pr-4">{call.stage}</td><td><CallRecordingActions selected={callId === call.id} canDelete={canDelete} busy={busy} onOpen={() => { setCallId(call.id); setError(null); setNotice(null); setUndoReceipt(null); }} onDelete={() => setDeleteTarget(call)} /></td></tr>)}</tbody></table></div> : <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">No recordings on this page.</p>}
      {(page > 1 || hasMore) ? <div className="mt-4 flex gap-3"><button className={secondaryButtonClassName} disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</button><span className="py-2 text-sm">Page {page}</span><button className={secondaryButtonClassName} disabled={!hasMore || loading} onClick={() => setPage(page + 1)}>Next</button></div> : null}
    </div>
    {error ? <div><InlineError message={error} /><button className={`${secondaryButtonClassName} mt-3`} disabled={busy} onClick={refresh} type="button">Reload call and review latest values</button></div> : null}
    {notice ? <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950 p-4 text-sm text-emerald-900 dark:text-emerald-200" role="status">{notice}</p> : null}
    {undoReceipt && !undoReceipt.revertedAt ? <CallUndo receipt={undoReceipt} busy={busy} onUndo={() => void undo(undoReceipt.id)} /> : null}
    {callId && detailLoading ? <p role="status" className="text-sm text-slate-500 dark:text-slate-400">Loading full conversation…</p> : null}
    {detail ? <>
      <div className={panel}>
        <h3 className="text-lg font-semibold">Full conversation</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{formatDate(detail.call.calledAt)} · {detail.call.contactName || "Contact person not specified"}</p>
        <audio key={detail.call.id} ref={audio} controls preload="none" className="mt-5 w-full" src={`${endpoint}/${detail.call.id}/audio`} aria-label="Private call recording" />
        {canExport ? <a className="mt-3 inline-block text-sm font-semibold text-emerald-800 dark:text-emerald-300 underline" href={`${endpoint}/${detail.call.id}/audio?download=1`}>Download for manual transcription</a> : null}
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Consent recorded: {formatDate(detail.call.consentAt)} · {detail.call.consentNote}</p>
        <GroqTranscriptionPanel key={detail.call.id} state={detail.transcription} version={transcript?.version ?? 0} audioBytes={detail.call.audioBytes} canTranscribe={canCreate && canExport} canCreate={canCreate} busy={busy} onTranscribe={(value) => void transcribe(value)} onReload={refresh} onUseDraft={(draft) => {
          setTranscriptText(draft.text || ""); setLanguage(draft.language || "Nepali / English"); setSourceTranscriptionId(draft.id); setTranscriptConfirmed(false);
          if (transcriptEditor.current) { transcriptEditor.current.open = true; transcriptEditor.current.scrollIntoView({ behavior: "smooth", block: "center" }); }
          setNotice("Draft loaded for review only. Check against the recording before confirming and saving.");
        }} />
        {transcript ? <div className="mt-5"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-semibold">Transcript v{transcript.version} · {transcript.language}</p><p className="text-xs text-slate-500 dark:text-slate-400">Saved by {transcript.createdBy.name}</p></div><label className={`${label} mt-4`}>Find in conversation<input className={inputClassName} type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label><TranscriptText text={transcript.text} search={search} /></div> : <p className="mt-5 text-sm text-slate-500 dark:text-slate-400">Waiting for a transcript.</p>}
        {canCreate ? <details ref={transcriptEditor} className="mt-5" open={!transcript || Boolean(sourceTranscriptionId)}><summary className="cursor-pointer text-sm font-semibold text-emerald-800 dark:text-emerald-300">{transcript ? "Add corrected transcript revision" : "Add full transcript"}</summary><form className="mt-4 space-y-4" onSubmit={addTranscript}>
          {sourceTranscriptionId ? <p className="text-sm text-emerald-800 dark:text-emerald-300">Reviewing a Groq draft. The original AI output is preserved separately.</p> : <p className="text-sm text-slate-500 dark:text-slate-400">You can still paste a manually prepared transcript here.</p>}
          <label className={label}>Language<input className={inputClassName} value={language} onChange={(e) => setLanguage(e.target.value)} required maxLength={100} /></label>
          <label className={label}>Full conversation<textarea className={inputClassName} rows={12} value={transcriptText} onChange={(e) => setTranscriptText(e.target.value)} maxLength={150000} required placeholder="[00:00] Sales: …&#10;[00:08] Contact: …&#10;Use [unclear] where the recording cannot be understood." /></label>
          <label className="flex items-start gap-3 text-sm"><input className="mt-1" checked={transcriptConfirmed} onChange={(e) => setTranscriptConfirmed(e.target.checked)} type="checkbox" required />I reviewed this transcript against the recording. Speaker labels, timestamps and unclear passages reflect what was heard.</label>
          <button className={primaryButtonClassName} disabled={busy} type="submit">Confirm and save transcript</button>
        </form></details> : null}
        {detail.transcripts.length > 1 ? <details className="mt-6"><summary className="cursor-pointer text-sm text-slate-600 dark:text-slate-400">Earlier transcript revisions (latest 10 retained in this view)</summary>{detail.transcripts.slice(1).map((t) => <details className="mt-3" key={t.id}><summary className="cursor-pointer text-sm">Version {t.version} · {formatDate(t.createdAt)} · {t.createdBy.name}</summary><TranscriptText text={t.text} search="" /></details>)}</details> : null}
      </div>
      {transcript ? <div className={panel}>
        <h3 className="text-lg font-semibold">Extracted information</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Keep existing values by default. Empty fields also require confirmation. Information absent from the transcript stays unchanged.</p>
        <GroqExtractionPanel key={transcript.id} state={detail.automaticExtraction} version={transcript.version} transcriptBytes={new TextEncoder().encode(transcript.text).length} canExtract={canCreate && canExport} busy={busy} onExtract={(regenerate) => void extractInformation(regenerate)} onReload={refresh} />
        {canCreate ? <details className="mt-5"><summary className="cursor-pointer text-sm font-semibold text-emerald-800 dark:text-emerald-300">Advanced: manual AI-result import for transcript v{transcript.version}</summary><div className="mt-3"><button className={secondaryButtonClassName} type="button" disabled={busy} onClick={() => void copyPrompt()}>{canExport ? "Copy extraction prompt + transcript" : "Copy extraction format"}</button></div><form className="mt-4 space-y-4" onSubmit={importExtraction}><label className={label}>AI result JSON<textarea className={`${inputClassName} font-mono`} rows={9} value={jsonText} onChange={(e) => setJsonText(e.target.value)} required maxLength={500000} placeholder={'{"schemaVersion":1,"summary":"…","facts":[],"findings":[]}'} /></label><button className={primaryButtonClassName} disabled={busy} type="submit">Validate and import suggestions</button></form></details> : null}
        {extraction ? <div className="mt-6 space-y-5">
          <div><h4 className="text-sm font-semibold">AI draft summary</h4><p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{extraction.result.summary || "No summary supplied."}</p></div>
          {!extraction.result.facts.length && !extraction.result.contacts?.length ? <p className="text-sm text-slate-600 dark:text-slate-400">No safely mapped field suggestions were found. Review any findings below; ambiguous names and numbers need manual mapping in the contact directory.</p> : null}
          <div className="space-y-4">{extraction.result.facts.map((fact) => {
            const comparison = compareCallFact(detail.discovery, fact); const decision = decisions.find((d) => d.field === fact.field);
            const readOnly = !canApply || Boolean(extraction.changeSet);
            return <article key={fact.field} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
              <div className="flex flex-wrap justify-between gap-2"><h4 className="font-semibold text-slate-900 dark:text-slate-100">{CALL_FIELD_LABELS[fact.field]}</h4><span className="text-xs text-slate-500 dark:text-slate-400">{comparison === "SAME" ? "Same value · no change" : comparison === "EMPTY" ? "Empty field" : "Different value · review required"} · AI hint: {fact.confidence.toLowerCase()}</span></div>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-slate-500 dark:text-slate-400">Existing</dt><dd className="mt-1 whitespace-pre-wrap break-words">{callFieldValue(detail.discovery, fact.field) || "Empty"}</dd></div><div><dt className="text-slate-500 dark:text-slate-400">Extracted</dt><dd className="mt-1 whitespace-pre-wrap break-words">{fact.value}</dd></div></dl>
              <blockquote className="mt-3 border-l-2 border-emerald-300 dark:border-emerald-900 pl-3 text-sm text-slate-600 dark:text-slate-400">“{fact.evidence}” {fact.timestamp ? <button className="ml-2 font-medium text-emerald-800 dark:text-emerald-300 underline" onClick={() => seek(fact.timestamp!)} type="button">{fact.timestamp}</button> : null}</blockquote>
              {!readOnly && comparison !== "SAME" ? <label className={`${label} mt-3`}>Your decision<select className={inputClassName} value={decision?.action === "ADD_ALTERNATIVE" ? `ALT:${decision.targetSlot}` : decision?.action ?? "KEEP"} onChange={(e) => { const value = e.target.value; setDecisions((current) => current.map((d) => d.field === fact.field ? value.startsWith("ALT:") ? { field: fact.field, action: "ADD_ALTERNATIVE", targetSlot: value.slice(4) as CallDecision["targetSlot"] } : { field: fact.field, action: value as "KEEP" | "APPLY" } : d)); }}><option value="KEEP">Keep existing / skip suggestion</option><option value="APPLY">{comparison === "EMPTY" ? "Fill empty field" : "Replace existing value"}</option>{fact.field.endsWith(".number") ? ACTIVE_PHONE_CONTACT_SLOTS.filter(({ key }) => !callFieldValue(detail.discovery, `${key}.number`)).map(({ key, label: slotLabel }) => <option key={key} value={`ALT:${key}`}>Add as {slotLabel.toLowerCase()} number</option>) : null}</select></label> : null}
            </article>;
          })}</div>
          <ExtractedContactReview contacts={extraction.result.contacts ?? []} discovery={detail.discovery} decisions={decisions} disabled={busy || !canApply || Boolean(extraction.changeSet)} onDecision={(decision) => setDecisions((current) => current.map((entry) => entry.field === decision.field ? decision : entry))} />
          {extraction.result.findings.length ? <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-4"><h4 className="text-sm font-semibold">Other findings and workflow suggestions</h4><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">These stay with the call for review. Current Status, Contact Logs and Follow-Up Tasks are below on Call info. Internal Notes remain on Discovery details. Ownership still requires its separate approval workflow.</p><ul className="mt-3 space-y-3">{extraction.result.findings.map((f, index) => <li className="text-sm" key={index}><span className="font-semibold">{f.category.toLowerCase()}: </span>{f.text}<blockquote className="mt-1 pl-3 text-slate-500 dark:text-slate-400">“{f.evidence}”</blockquote></li>)}</ul><div className="mt-4 flex flex-wrap gap-4"><a className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 underline" href="#call-workflow">Go to status, contact logs and tasks</a><Link className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 underline" href={discoveryPageHref(`/app/discoveries/${discoveryId}`, listHref)}>Open Discovery notes and sources</Link></div></div> : null}
          {!extraction.changeSet && canApply ? <button className={primaryButtonClassName} disabled={busy} type="button" onClick={prepareConfirmation}>Review selected changes</button> : extraction.changeSet ? <p className="text-sm text-slate-600 dark:text-slate-400">This extraction was reviewed. See its receipt below; import a new result to make another proposal.</p> : <p className="text-sm text-slate-600 dark:text-slate-400">Discovery edit and Contact create permissions are required to apply a review.</p>}
        </div> : <p className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-900 dark:text-amber-200" role="status">Transcript saved; extraction is the next step. Confirm permission above and click Extract information, or import an AI result under Advanced. Transcription alone does not fill contact numbers. After extraction, select each number’s destination and confirm the changes.</p>}
      </div> : null}
      {detail.extractions.some((e) => e.changeSet) ? <div className={panel}><h3 className="text-lg font-semibold">Review & Undo history</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Latest 20 extraction records. All revisions are preserved. Recovery administrators can revert a batch for 30 days if the Discovery has not changed since it was applied.</p>{detail.extractions.filter((e) => e.changeSet).map((e) => {
        const receipt = e.changeSet!;
        return <div key={receipt.id} className="mt-5 border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-sm font-semibold">{receipt.changes.length} changed fields · {receipt.appliedBy.name} · {formatDate(receipt.appliedAt)}</p>
          <ChangeTable changes={receipt.changes} />
          <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-emerald-800 dark:text-emerald-300">Evidence and review decisions</summary>
            <p className="mt-3 whitespace-pre-wrap text-sm">{e.result.summary}</p>
            {e.result.facts.map((f) => <div className="mt-3 text-sm" key={f.field}><p>{CALL_FIELD_LABELS[f.field]} · {receipt.decisions.find((d) => d.field === f.field)?.action.toLowerCase().replaceAll("_", " ")}</p><blockquote className="mt-1 border-l-2 pl-3 text-slate-600 dark:text-slate-400">“{f.evidence}” {f.timestamp || ""}</blockquote></div>)}
            {(e.result.contacts ?? []).map((contact, index) => { const decision = receipt.decisions.find((d) => d.field === CONTACT_REVIEW_KEYS[index]); return <div className="mt-3 text-sm" key={index}><p>{contact.number} · {decision?.action === "APPLY" ? PHONE_CONTACT_SLOTS.find((slot) => slot.key === decision.targetSlot)?.label : "Kept existing / skipped"}</p><blockquote className="mt-1 border-l-2 pl-3 text-slate-600 dark:text-slate-400">“{contact.evidence}”</blockquote></div>; })}
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Transcript revision: {detail.transcripts.find((t) => t.id === e.transcriptId)?.version ?? "earlier revision"} · Extraction saved by {e.createdBy.name} at {formatDate(e.createdAt)}</p>
          </details>
          {receipt.revertedAt ? <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Reverted by {receipt.revertedBy?.name} · {formatDate(receipt.revertedAt)}</p> : canRecover && receipt.changes.length > 0 ? <><p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Recovery deadline: {formatDate(receipt.recoveryUntil)}</p><button className={`${secondaryButtonClassName} mt-3`} disabled={busy} onClick={() => setRevertTarget(receipt.id)} type="button">Review batch revert</button></> : null}
        </div>;
      })}</div> : null}
    </> : null}
    {confirmChanges !== null ? <ManagementDialog title="Confirm selected changes" description="Only the fields listed below will change. The server will check for newer edits before applying this batch." busy={busy} onClose={() => setConfirmChanges(null)}><ChangeTable changes={confirmChanges} /><p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{confirmChanges.length ? "You can Undo for 10 seconds after applying. The old values and evidence remain in review history." : "No Discovery data will change. Your review decisions will be saved."}</p><div className="mt-6 flex justify-end gap-3"><button className={secondaryButtonClassName} disabled={busy} onClick={() => setConfirmChanges(null)}>Back to review</button><button className={primaryButtonClassName} disabled={busy} onClick={() => void apply()}>{busy ? "Applying…" : confirmChanges.length ? "Confirm and apply" : "Confirm review"}</button></div></ManagementDialog> : null}
    {revertTarget ? <ManagementDialog title="Revert this batch?" description="Restore the recorded previous values. If anyone edited the Discovery afterward, the entire revert will stop. Call history stays available." busy={busy} onClose={() => setRevertTarget(null)}><ChangeTable changes={detail?.extractions.find((e) => e.changeSet?.id === revertTarget)?.changeSet?.changes ?? []} /><div className="mt-5 flex justify-end gap-3"><button className={secondaryButtonClassName} disabled={busy} onClick={() => setRevertTarget(null)}>Cancel</button><button className={primaryButtonClassName} disabled={busy} onClick={() => void undo(revertTarget)}>Confirm revert</button></div></ManagementDialog> : null}
    {deleteTarget ? <DeleteRecordingDialog call={deleteTarget} busy={busy} error={error} onClose={() => setDeleteTarget(null)} onConfirm={() => void deleteRecording()} /> : null}
  </section>;
}

export function CallRecordingActions({ selected, canDelete, busy, onOpen, onDelete }: {
  selected: boolean; canDelete: boolean; busy: boolean; onOpen: () => void; onDelete: () => void;
}) {
  return <div className="flex flex-wrap gap-2">
    <button className={secondaryButtonClassName} disabled={busy} onClick={onOpen} type="button">{selected ? "Selected" : "Open"}</button>
    {canDelete ? <button className="rounded-lg border border-red-200 dark:border-red-900 px-3 py-2 text-sm font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-50" disabled={busy} onClick={onDelete} type="button">Delete recording</button> : null}
  </div>;
}

export function DeleteRecordingDialog({ call, busy, error, onClose, onConfirm }: {
  call: CallListItem; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void;
}) {
  return <ManagementDialog title="Delete this recording?" description="Move this recording and its conversation to Deleted Items. This is recoverable deletion, not permanent erasure." busy={busy} onClose={onClose}>
    <p className="text-sm font-semibold">{formatDate(call.calledAt)} · {call.contactName || "Contact person not specified"}</p>
    <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Audio, transcripts, AI drafts and review history will become unavailable until restored. Undo is available for 10 seconds; an authorized administrator can recover them for 30 days. The stored audio is retained for recovery.</p>
    <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Contact fields already updated from this conversation will not be reverted. Audio or text already sent to Groq cannot be recalled, but pending transcription and extraction results will not be saved.</p>
    {error ? <InlineError message={error} /> : null}
    <div className="mt-6 flex justify-end gap-3">
      <button className={secondaryButtonClassName} disabled={busy} onClick={onClose} type="button">Cancel</button>
      <button className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50" disabled={busy} onClick={onConfirm} type="button">{busy ? "Deleting…" : "Confirm deletion"}</button>
    </div>
  </ManagementDialog>;
}

export function ChangeTable({ changes }: { changes: CallChange[] }) {
  return changes.length ? <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="py-2 pr-3">Field</th><th className="pr-3">Before</th><th>Applied value</th></tr></thead><tbody>{changes.map((change) => <tr className="border-b border-slate-100 dark:border-slate-800" key={change.field}><th className="py-3 pr-3 align-top font-medium">{CALL_FIELD_LABELS[change.field]}</th><td className="max-w-xs whitespace-pre-wrap break-words py-3 pr-3 align-top">{change.before || "Empty"}</td><td className="max-w-xs whitespace-pre-wrap break-words py-3 align-top">{change.after}</td></tr>)}</tbody></table></div> : <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">No field changes.</p>;
}
export function TranscriptText({ text, search }: { text: string; search: string }) {
  const query = search.trim();
  const index = query ? text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase()) : -1;
  return <div className="mt-3"><p className="text-xs text-slate-500 dark:text-slate-400">{query ? index >= 0 ? "First match highlighted" : "No matching text" : "Full text · preserved as supplied"}</p><div className="mt-2 max-h-[32rem] overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 dark:bg-slate-950 p-4 text-sm leading-7 text-slate-800 dark:text-slate-200">{index >= 0 ? <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</> : text}</div></div>;
}
function CallUndo({ receipt, busy, onUndo }: { receipt: CallChangeSetView; busy: boolean; onUndo: () => void }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((Date.parse(receipt.undoUntil) - Date.now()) / 1000)));
  useEffect(() => { const tick = () => setRemaining(Math.max(0, Math.ceil((Date.parse(receipt.undoUntil) - Date.now()) / 1000))); tick(); const timer = setInterval(tick, 250); return () => clearInterval(timer); }, [receipt.undoUntil]);
  if (remaining === 0) return null;
  return <div className="sticky top-4 z-20 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-900 p-4 text-white shadow-lg" role="status"><span className="text-sm">{receipt.changes.length} changes applied · Undo available for {remaining}s</span><button className="rounded-lg bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 disabled:opacity-50" disabled={busy} onClick={onUndo} type="button">Undo batch</button></div>;
}

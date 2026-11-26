"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  type DiscoverySourceRecord,
} from "./discovery-record";
import {
  formatDate,
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
} from "./management-shared";

type DiscoverySourcesProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
};

type SourcePayload = {
  sourceType: string;
  sourceUrl: string | null;
  externalReference: string | null;
  collectedAt: string | null;
  notes: string | null;
};

export function DiscoverySources({
  discoveryId,
  canView,
  canCreate,
  canEdit,
}: DiscoverySourcesProps) {
  const [sources, setSources] = useState<DiscoverySourceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; source: DiscoverySourceRecord } | null
  >(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadSources = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ sources: DiscoverySourceRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/sources`,
      { cache: "no-store", signal },
    );
    setSources(body.sources);
  }, [discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        await loadSources(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Discovery Sources."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canView, loadSources]);

  if (!canView) return null;

  async function saveSource(payload: SourcePayload) {
    setIsMutating(true);
    setMutationError(null);
    try {
      const editSource = dialog?.kind === "edit" ? dialog.source : null;
      const url = editSource
        ? `/api/discoveries/${encodeURIComponent(discoveryId)}/sources/${encodeURIComponent(editSource.id)}`
        : `/api/discoveries/${encodeURIComponent(discoveryId)}/sources`;
      await requestJson(url, {
        method: editSource ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await loadSources();
      setDialog(null);
    } catch (saveError) {
      setMutationError(saveError);
      throw saveError;
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Sources</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Where this Discovery information was collected.</p>
        </div>
        {canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Add Source</button> : null}
      </div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Sources…</p> : sources.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Sources recorded.</p> : (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {sources.map((source) => <article className="rounded-xl border border-slate-200 dark:border-slate-800 p-4" key={source.id}>
            <div className="flex items-start justify-between gap-4"><div><h3 className="font-semibold text-slate-950 dark:text-slate-100">{source.sourceType}</h3>{source.sourceUrl ? <a className="mt-1 block break-all text-sm font-medium text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200" href={source.sourceUrl} rel="noreferrer" target="_blank">Open source URL</a> : null}</div>{canEdit ? <button className={secondaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "edit", source }); }} type="button">Edit</button> : null}</div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2"><SourceValue label="External Reference" value={source.externalReference} /><SourceValue label="Collected At" value={source.collectedAt ? formatDateTime(source.collectedAt) : null} /><SourceValue label="Created By" value={source.createdBy?.name ?? null} /><SourceValue label="Updated" value={formatDate(source.updatedAt)} /></dl>
            {source.notes ? <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Notes</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{source.notes}</p></div> : null}
          </article>)}
        </div>
      )}
      {dialog ? <ManagementDialog busy={isMutating} description="Source Type remains flexible operational data. Source records are preserved and have no delete action." onClose={() => { if (!isMutating) setDialog(null); }} title={dialog.kind === "edit" ? "Edit Source" : "Add Source"}><SourceForm busy={isMutating} error={mutationError} initial={dialog.kind === "edit" ? dialog.source : undefined} onCancel={() => setDialog(null)} onSave={saveSource} /></ManagementDialog> : null}
    </section>
  );
}

function SourceForm({ busy, error, initial, onCancel, onSave }: { busy: boolean; error: unknown; initial?: DiscoverySourceRecord; onCancel: () => void; onSave: (payload: SourcePayload) => Promise<void> }) {
  const [sourceType, setSourceType] = useState(initial?.sourceType ?? "");
  const [sourceUrl, setSourceUrl] = useState(initial?.sourceUrl ?? "");
  const [externalReference, setExternalReference] = useState(initial?.externalReference ?? "");
  const [collectedAt, setCollectedAt] = useState(toDateTimeLocal(initial?.collectedAt));
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    try {
      if (!sourceType.trim()) throw new Error("Source Type is required.");
      const collectedDate = collectedAt ? new Date(collectedAt) : null;
      if (collectedDate && Number.isNaN(collectedDate.getTime())) throw new Error("Collected At must be a valid date and time.");
      await onSave({
        sourceType: sourceType.trim(),
        sourceUrl: blankToNull(sourceUrl),
        externalReference: blankToNull(externalReference),
        collectedAt: collectedDate?.toISOString() ?? null,
        notes: blankToNull(notes),
      });
    } catch (submitError) {
      setLocalError(getErrorMessage(submitError, "Enter valid Source details."));
    }
  }

  return <form className="mt-5 space-y-4" onSubmit={submit}>
    {localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to save Source.")} /> : null}
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Source Type</span><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setSourceType(event.target.value)} placeholder="Google Maps, Field Discovery, Referral…" required value={sourceType} /></label>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Source URL</span><input className={inputClassName} disabled={busy} maxLength={2048} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://" type="url" value={sourceUrl} /></label>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">External Reference</span><input className={inputClassName} disabled={busy} maxLength={500} onChange={(event) => setExternalReference(event.target.value)} value={externalReference} /></label>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Collected At</span><input className={inputClassName} disabled={busy} onChange={(event) => setCollectedAt(event.target.value)} type="datetime-local" value={collectedAt} /></label>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Notes</span><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20000} onChange={(event) => setNotes(event.target.value)} value={notes} /></label>
    <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save Source" : "Add Source"}</button></div>
  </form>;
}

function SourceValue({ label, value }: { label: string; value: string | null }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-slate-800 dark:text-slate-200">{value || "—"}</dd></div>;
}

function blankToNull(value: string): string | null { return value.trim() || null; }
function formatDateTime(value: string): string { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
function toDateTimeLocal(value: string | null | undefined): string { if (!value) return ""; const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }

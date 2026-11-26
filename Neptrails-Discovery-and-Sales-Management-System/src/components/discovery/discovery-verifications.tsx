"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  type DiscoveryVerificationRecord,
  type VerificationResultValue,
} from "./discovery-record";
import {
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
} from "./management-shared";

const VERIFICATION_RESULTS: VerificationResultValue[] = [
  "VERIFIED",
  "FAILED",
  "NEEDS_REVIEW",
];

type VerificationPayload = {
  verificationType: string;
  result: VerificationResultValue;
  notes: string | null;
  verifiedAt: string;
};

type DiscoveryVerificationsProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
};

export function DiscoveryVerifications({
  discoveryId,
  canView,
  canCreate,
  canEdit,
}: DiscoveryVerificationsProps) {
  const [verifications, setVerifications] = useState<DiscoveryVerificationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; verification: DiscoveryVerificationRecord } | null
  >(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadVerifications = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ verifications: DiscoveryVerificationRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/verifications`,
      { cache: "no-store", signal },
    );
    setVerifications(body.verifications);
  }, [discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        await loadVerifications(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Verifications."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canView, loadVerifications]);

  if (!canView) return null;

  async function save(payload: VerificationPayload) {
    setIsMutating(true);
    setMutationError(null);
    try {
      const editing = dialog?.kind === "edit" ? dialog.verification : null;
      const url = editing
        ? `/api/discoveries/${encodeURIComponent(discoveryId)}/verifications/${encodeURIComponent(editing.id)}`
        : `/api/discoveries/${encodeURIComponent(discoveryId)}/verifications`;
      await requestJson(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await loadVerifications();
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
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Verification</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Manual verification history. Results do not change Discovery status automatically.</p>
        </div>
        {canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Add Verification</button> : null}
      </div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Verifications…</p> : verifications.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Verifications recorded.</p> : (
        <div className="mt-5 space-y-4">
          {verifications.map((verification) => (
            <article className="rounded-xl border border-slate-200 dark:border-slate-800 p-4" key={verification.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><h3 className="font-semibold text-slate-950 dark:text-slate-100">{verification.verificationType}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{formatDateTime(verification.verifiedAt)} · {verification.verifiedBy?.name ?? "Former or unavailable user"}</p></div>
                <div className="flex items-center gap-3"><VerificationBadge result={verification.result} />{canEdit ? <button className={secondaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "edit", verification }); }} type="button">Edit</button> : null}</div>
              </div>
              {verification.notes ? <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{verification.notes}</p> : null}
            </article>
          ))}
        </div>
      )}
      {dialog ? <ManagementDialog busy={isMutating} description="Verification records are independent from the Discovery workflow status." onClose={() => { if (!isMutating) setDialog(null); }} title={dialog.kind === "edit" ? "Edit Verification" : "Add Verification"}><VerificationForm busy={isMutating} error={mutationError} initial={dialog.kind === "edit" ? dialog.verification : undefined} onCancel={() => setDialog(null)} onSave={save} /></ManagementDialog> : null}
    </section>
  );
}

function VerificationForm({ busy, error, initial, onCancel, onSave }: { busy: boolean; error: unknown; initial?: DiscoveryVerificationRecord; onCancel: () => void; onSave: (payload: VerificationPayload) => Promise<void> }) {
  const [verificationType, setVerificationType] = useState(initial?.verificationType ?? "");
  const [result, setResult] = useState<VerificationResultValue>(initial?.result ?? "NEEDS_REVIEW");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [verifiedAt, setVerifiedAt] = useState(toDateTimeLocal(initial?.verifiedAt ?? new Date().toISOString()));
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLocalError(null);
    try {
      if (!verificationType.trim()) throw new Error("Verification Type is required.");
      const date = new Date(verifiedAt);
      if (Number.isNaN(date.getTime())) throw new Error("Verified Date/Time is required.");
      await onSave({ verificationType: verificationType.trim(), result, notes: blankToNull(notes), verifiedAt: date.toISOString() });
    } catch (submitError) {
      setLocalError(getErrorMessage(submitError, "Enter valid Verification details."));
    }
  }

  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to save Verification.")} /> : null}<FormField label="Verification Type"><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setVerificationType(event.target.value)} required value={verificationType} /></FormField><div className="grid gap-4 sm:grid-cols-2"><FormField label="Result"><select className={inputClassName} disabled={busy} onChange={(event) => setResult(event.target.value as VerificationResultValue)} value={result}>{VERIFICATION_RESULTS.map((value) => <option key={value} value={value}>{formatEnum(value)}</option>)}</select></FormField><FormField label="Verified Date/Time"><input className={inputClassName} disabled={busy} onChange={(event) => setVerifiedAt(event.target.value)} required type="datetime-local" value={verifiedAt} /></FormField></div><FormField label="Notes"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20_000} onChange={(event) => setNotes(event.target.value)} value={notes} /></FormField><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save Verification" : "Add Verification"}</button></div></form>;
}

function VerificationBadge({ result }: { result: VerificationResultValue }) { const className = result === "VERIFIED" ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300" : result === "FAILED" ? "bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300" : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"; return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>{formatEnum(result)}</span>; }
function FormField({ children, label }: { children: React.ReactNode; label: string }) { return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>; }
function formatEnum(value: string) { return value.toLocaleLowerCase("en-US").split("_").map((part) => part.charAt(0).toLocaleUpperCase("en-US") + part.slice(1)).join(" "); }
function blankToNull(value: string) { return value.trim() || null; }
function formatDateTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
function toDateTimeLocal(value: string) { const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }

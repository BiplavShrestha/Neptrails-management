"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  formatDiscoveryStatus,
  type ContactLogRecord,
  type DiscoveryStatusValue,
  type StatusTransitionOption,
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
import {
  CONTACT_ATTEMPT_STATES,
  CONTACT_OUTCOMES,
} from "@/lib/contact-outcomes";

type ContactLogsProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canChangeStatus: boolean;
  onStatusChanged: (status: DiscoveryStatusValue) => void;
  refreshKey?: number;
};

type ContactPayload = {
  contactedAt: string;
  contactMode: string;
  contactNumber: string | null;
  attemptState: string | null;
  outcome: string | null;
  purpose: string | null;
  details: string | null;
  status?: DiscoveryStatusValue;
  reason?: string | null;
};

type StatusOptions = {
  currentStatus: DiscoveryStatusValue;
  allowedTransitions: StatusTransitionOption[];
};

export function ContactLogs({
  discoveryId,
  canView,
  canCreate,
  canEdit,
  canChangeStatus,
  onStatusChanged,
  refreshKey = 0,
}: ContactLogsProps) {
  const [contacts, setContacts] = useState<ContactLogRecord[]>([]);
  const [statusOptions, setStatusOptions] = useState<StatusOptions | null>(null);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; contact: ContactLogRecord } | null
  >(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadContacts = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ contacts: ContactLogRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/contacts`,
      { cache: "no-store", signal },
    );
    setContacts(body.contacts);
  }, [discoveryId]);

  const loadStatusOptions = useCallback(async (signal?: AbortSignal) => {
    if (!canChangeStatus) return;
    const body = await requestJson<StatusOptions>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/status-options`,
      { cache: "no-store", signal },
    );
    setStatusOptions(body);
  }, [canChangeStatus, discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        await Promise.all([
          loadContacts(controller.signal),
          loadStatusOptions(controller.signal),
        ]);
        if (!controller.signal.aborted) setError(null);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Contact Logs."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canView, loadContacts, loadStatusOptions, refreshKey]);

  if (!canView) return null;

  async function save(payload: ContactPayload) {
    setIsMutating(true);
    setMutationError(null);
    try {
      const editing = dialog?.kind === "edit" ? dialog.contact : null;
      const url = editing
        ? `/api/discoveries/${encodeURIComponent(discoveryId)}/contacts/${encodeURIComponent(editing.id)}`
        : `/api/discoveries/${encodeURIComponent(discoveryId)}/contacts`;
      const body = await requestJson<{
        contact?: ContactLogRecord;
        statusTransition?: { status: DiscoveryStatusValue; changed: boolean } | null;
      }>(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (body.statusTransition?.changed) {
        onStatusChanged(body.statusTransition.status);
      }
      await Promise.all([loadContacts(), loadStatusOptions()]);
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
        <div><h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Contact Logs</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Append-oriented outreach history with separate attempt and feedback fields.</p></div>
        {canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Add Contact</button> : null}
      </div>
      <p className="mt-4 text-sm text-slate-500">Activities are optional in every phase. Use Purpose and Details to record verification, claim links, guides shared, follow-up or manual bookable confirmation; Contact Mode records the channel.</p>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Contact Logs…</p> : contacts.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Contact Logs recorded.</p> : <div className="mt-5 space-y-4">
        {contacts.map((contact) => <article className="rounded-xl border border-slate-200 dark:border-slate-800 p-4" key={contact.id}>
          <div className="flex flex-wrap items-start justify-between gap-4"><div><h3 className="font-semibold text-slate-950 dark:text-slate-100">{contact.contactMode}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{formatDateTime(contact.contactedAt)} · {contact.createdBy?.name ?? "Former or unavailable user"}</p></div>{canEdit ? <button className={secondaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "edit", contact }); }} type="button">Edit</button> : null}</div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4"><ContactValue label="Contact Number" value={contact.contactNumber} /><ContactValue label="Attempt State" value={contact.attemptState} /><ContactValue label="Feedback" value={contact.outcome} /><ContactValue label="Purpose" value={contact.purpose} /></dl>
          {contact.statusHistory ? <p className="mt-4 rounded-lg bg-emerald-50 dark:bg-emerald-950 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">Linked transition: {contact.statusHistory.previousStatus ? formatDiscoveryStatus(contact.statusHistory.previousStatus) : "Baseline"} → {formatDiscoveryStatus(contact.statusHistory.newStatus)}</p> : null}
          {contact.details ? <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Details</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{contact.details}</p></div> : null}
        </article>)}
      </div>}
      {dialog ? <ManagementDialog busy={isMutating} description="Contact history is preserved. Editing cannot change a linked status-history event." onClose={() => { if (!isMutating) setDialog(null); }} title={dialog.kind === "edit" ? "Edit Contact" : "Add Contact"}><ContactForm busy={isMutating} canChangeStatus={canChangeStatus && dialog.kind === "create"} error={mutationError} initial={dialog.kind === "edit" ? dialog.contact : undefined} onCancel={() => setDialog(null)} onSave={save} statusOptions={statusOptions} /></ManagementDialog> : null}
    </section>
  );
}

function ContactForm({ busy, canChangeStatus, error, initial, onCancel, onSave, statusOptions }: { busy: boolean; canChangeStatus: boolean; error: unknown; initial?: ContactLogRecord; onCancel: () => void; onSave: (payload: ContactPayload) => Promise<void>; statusOptions: StatusOptions | null }) {
  const [contactedAt, setContactedAt] = useState(toDateTimeLocal(initial?.contactedAt ?? new Date().toISOString()));
  const [contactMode, setContactMode] = useState(initial?.contactMode ?? "");
  const [contactNumber, setContactNumber] = useState(initial?.contactNumber ?? "");
  const [attemptState, setAttemptState] = useState(initial?.attemptState ?? "");
  const [outcome, setOutcome] = useState(initial?.outcome ?? "");
  const [purpose, setPurpose] = useState(initial?.purpose ?? "");
  const [details, setDetails] = useState(initial?.details ?? "");
  const [changeStatus, setChangeStatus] = useState(false);
  const [status, setStatus] = useState<DiscoveryStatusValue | "">("");
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const selected = statusOptions?.allowedTransitions.find((option) => option.status === status);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLocalError(null);
    try {
      const date = new Date(contactedAt);
      if (Number.isNaN(date.getTime())) throw new Error("Contact Date/Time is required.");
      if (!contactMode.trim()) throw new Error("Contact Mode is required.");
      if (changeStatus && !status) throw new Error("Select a new status.");
      if (changeStatus && selected?.reasonRequired && !reason.trim()) throw new Error("A reason is required for this transition.");
      await onSave({ contactedAt: date.toISOString(), contactMode: contactMode.trim(), contactNumber: blankToNull(contactNumber), attemptState: blankToNull(attemptState), outcome: blankToNull(outcome), purpose: blankToNull(purpose), details: blankToNull(details), ...(changeStatus && status ? { status, reason: blankToNull(reason) } : {}) });
    } catch (submitError) { setLocalError(getErrorMessage(submitError, "Enter valid Contact details.")); }
  }

  return <form className="mt-5 space-y-4" onSubmit={submit}>
    {localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to save Contact Log.")} /> : null}
    <div className="grid gap-4 sm:grid-cols-2"><FormField label="Contact Date/Time"><input className={inputClassName} disabled={busy} onChange={(event) => setContactedAt(event.target.value)} required type="datetime-local" value={contactedAt} /></FormField><FormField label="Contact Mode"><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setContactMode(event.target.value)} placeholder="Phone Call, Email, Visit…" required value={contactMode} /></FormField><FormField label="Contact Number"><input className={inputClassName} disabled={busy} inputMode="tel" maxLength={100} onChange={(event) => setContactNumber(event.target.value)} placeholder="Number used for this attempt" type="tel" value={contactNumber} /></FormField><FormField label="Attempt State"><input className={inputClassName} disabled={busy} list="contact-attempt-states" maxLength={500} onChange={(event) => setAttemptState(event.target.value)} placeholder="Choose or enter an attempt state" value={attemptState} /><datalist id="contact-attempt-states">{CONTACT_ATTEMPT_STATES.map((value) => <option key={value} value={value} />)}</datalist></FormField><FormField label="Feedback"><input className={inputClassName} disabled={busy} list="contact-outcomes" maxLength={500} onChange={(event) => setOutcome(event.target.value)} placeholder="Choose or enter feedback" value={outcome} /><datalist id="contact-outcomes">{CONTACT_OUTCOMES.map((value) => <option key={value} value={value} />)}</datalist></FormField></div>
    <FormField label="Purpose"><input className={inputClassName} disabled={busy} maxLength={500} onChange={(event) => setPurpose(event.target.value)} value={purpose} /></FormField>
    <FormField label="Details"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20000} onChange={(event) => setDetails(event.target.value)} value={details} /></FormField>
    {canChangeStatus && statusOptions?.allowedTransitions.length ? <fieldset className="rounded-xl border border-slate-200 dark:border-slate-800 p-4"><label className="flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-slate-100"><input checked={changeStatus} disabled={busy} onChange={(event) => { setChangeStatus(event.target.checked); if (event.target.checked && !status) setStatus(statusOptions.allowedTransitions[0]!.status); }} type="checkbox" />Change Discovery status with this Contact</label>{changeStatus ? <div className="mt-4 space-y-4"><FormField label="New Status"><select className={inputClassName} disabled={busy} onChange={(event) => setStatus(event.target.value as DiscoveryStatusValue)} value={status}>{statusOptions.allowedTransitions.map((option) => <option key={option.status} value={option.status}>{formatDiscoveryStatus(option.status)}{option.reasonRequired ? " — reason required" : ""}</option>)}</select></FormField><FormField label={`Reason ${selected?.reasonRequired ? "(required)" : "(optional)"}`}><textarea className={`${inputClassName} min-h-20`} disabled={busy} maxLength={10000} onChange={(event) => setReason(event.target.value)} value={reason} /></FormField></div> : null}</fieldset> : null}
    <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save Contact" : "Add Contact"}</button></div>
  </form>;
}

function FormField({ children, label }: { children: React.ReactNode; label: string }) { return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>; }
function ContactValue({ label, value }: { label: string; value: string | null }) { return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-slate-800 dark:text-slate-200">{value || "—"}</dd></div>; }
function blankToNull(value: string): string | null { return value.trim() || null; }
function formatDateTime(value: string): string { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
function toDateTimeLocal(value: string): string { const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }

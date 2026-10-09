"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  formatDiscoveryStatus,
  type DiscoveryStatusValue,
  type StatusHistoryRecord,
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

type StatusOptionsResponse = {
  currentStatus: DiscoveryStatusValue;
  allowedTransitions: StatusTransitionOption[];
};

type DiscoveryStatusWorkflowProps = {
  discoveryId: string;
  currentStatus: DiscoveryStatusValue;
  canChangeStatus: boolean;
  onStatusChanged: (status: DiscoveryStatusValue) => void;
  refreshKey?: number;
};

export function DiscoveryStatusWorkflow({
  discoveryId,
  currentStatus,
  canChangeStatus,
  onStatusChanged,
  refreshKey = 0,
}: DiscoveryStatusWorkflowProps) {
  const [history, setHistory] = useState<StatusHistoryRecord[]>([]);
  const [options, setOptions] = useState<StatusOptionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadWorkflow = useCallback(async (signal?: AbortSignal) => {
    const [historyBody, optionsBody] = await Promise.all([
      requestJson<{ history: StatusHistoryRecord[] }>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/status-history`,
        { cache: "no-store", signal },
      ),
      requestJson<StatusOptionsResponse>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/status-options`,
        { cache: "no-store", signal },
      ),
    ]);
    setHistory(historyBody.history);
    setOptions(optionsBody);
  }, [discoveryId]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        await loadWorkflow(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load status history."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [loadWorkflow, refreshKey]);

  async function changeStatus(status: DiscoveryStatusValue, reason: string | null) {
    setIsMutating(true);
    setMutationError(null);
    try {
      const body = await requestJson<{ status: DiscoveryStatusValue }>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/status`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, reason }),
        },
      );
      onStatusChanged(body.status);
      await loadWorkflow();
      setChanging(false);
    } catch (changeError) {
      setMutationError(changeError);
      throw changeError;
    } finally {
      setIsMutating(false);
    }
  }

  const allowedTransitions = options?.allowedTransitions ?? [];

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Status History</h2>
          <p className="mt-1 text-sm text-slate-600">Append-only history of dedicated workflow changes.</p>
        </div>
        {canChangeStatus ? <button className={primaryButtonClassName} disabled={allowedTransitions.length === 0} onClick={() => { setMutationError(null); setChanging(true); }} type="button">Change Status</button> : null}
      </div>
      <div className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><span className="font-semibold">Current Status:</span> {formatDiscoveryStatus(options?.currentStatus ?? currentStatus)}</div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p className="mt-5 text-sm text-slate-600">Loading Status History…</p> : history.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">No status changes recorded yet.</p> : (
        <ol className="mt-5 space-y-4">
          {history.map((entry) => <li className="relative rounded-xl border border-slate-200 p-4" key={entry.id}>
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-950"><span>{entry.previousStatus ? formatDiscoveryStatus(entry.previousStatus) : "Baseline"}</span><span aria-hidden="true" className="text-slate-400">→</span><span>{formatDiscoveryStatus(entry.newStatus)}</span></div>
            <p className="mt-1 text-xs text-slate-500">{formatDateTime(entry.changedAt)} · {entry.changedBy?.name ?? "Former or unavailable user"}</p>
            {entry.reason ? <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{entry.reason}</p> : null}
          </li>)}
        </ol>
      )}
      <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">Published, Listed, and Bookable are internal workflow states. They do not publish or synchronize with the main NepTrails platform.</p>
      {changing && options ? <ManagementDialog busy={isMutating} description="Choose one approved transition. This creates append-only history and does not modify owner information." onClose={() => { if (!isMutating) setChanging(false); }} title="Change Status"><StatusChangeForm busy={isMutating} currentStatus={options.currentStatus} error={mutationError} onCancel={() => setChanging(false)} onConfirm={changeStatus} options={allowedTransitions} /></ManagementDialog> : null}
    </section>
  );
}

function StatusChangeForm({ busy, currentStatus, error, onCancel, onConfirm, options }: { busy: boolean; currentStatus: DiscoveryStatusValue; error: unknown; onCancel: () => void; onConfirm: (status: DiscoveryStatusValue, reason: string | null) => Promise<void>; options: StatusTransitionOption[] }) {
  const [targetStatus, setTargetStatus] = useState<DiscoveryStatusValue>(options[0]!.status);
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const selected = options.find(({ status }) => status === targetStatus)!;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    try {
      if (selected.reasonRequired && !reason.trim()) throw new Error("A reason is required for this transition.");
      await onConfirm(targetStatus, reason.trim() || null);
    } catch (submitError) {
      setLocalError(getErrorMessage(submitError, "Unable to change status."));
    }
  }

  return <form className="mt-5 space-y-5" onSubmit={submit}>
    {localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to change status.")} /> : null}
    <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700"><span className="font-semibold">Current:</span> {formatDiscoveryStatus(currentStatus)}</div>
    <label className="block"><span className="text-sm font-medium text-slate-800">New Status</span><select className={inputClassName} disabled={busy} onChange={(event) => setTargetStatus(event.target.value as DiscoveryStatusValue)} value={targetStatus}>{options.map((option) => <option key={option.status} value={option.status}>{formatDiscoveryStatus(option.status)}{option.reasonRequired ? " — reason required" : ""}</option>)}</select></label>
    <label className="block"><span className="text-sm font-medium text-slate-800">Reason {selected.reasonRequired ? "(required)" : "(optional)"}</span><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={10000} onChange={(event) => setReason(event.target.value)} value={reason} /></label>
    <p className="text-sm text-slate-600">Confirming will update the current internal workflow status and add an immutable history entry.</p>
    <div className="flex justify-end gap-3 border-t border-slate-200 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Changing…" : "Confirm status change"}</button></div>
  </form>;
}

function formatDateTime(value: string): string { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }

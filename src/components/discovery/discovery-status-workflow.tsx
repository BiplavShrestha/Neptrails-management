"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  formatDiscoveryStatus,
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

import { DiscoveryStageQuestions } from "./discovery-stage-questions";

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
  const [options, setOptions] = useState<StatusOptionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadWorkflow = useCallback(async (signal?: AbortSignal) => {
    const optionsBody = await requestJson<StatusOptionsResponse>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/status-options`,
      { cache: "no-store", signal },
    );
    if (signal?.aborted) return;
    setError(null);
    setOptions(optionsBody);
  }, [discoveryId]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        await loadWorkflow(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load current status."));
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
    <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Current Status</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">The hotel’s current stage and questions for your next conversation.</p>
        </div>
        {canChangeStatus ? <button className={primaryButtonClassName} disabled={allowedTransitions.length === 0} onClick={() => { setMutationError(null); setChanging(true); }} type="button">Change Status</button> : null}
      </div>
      <div className="mt-4 rounded-xl bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200"><span className="font-semibold">Current Status:</span> {formatDiscoveryStatus(options?.currentStatus ?? currentStatus)}</div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Loading current status…</p> : null}
      <DiscoveryStageQuestions key={options?.currentStatus ?? currentStatus} stage={options?.currentStatus ?? currentStatus} />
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
    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-3 text-sm text-slate-700 dark:text-slate-300"><span className="font-semibold">Current:</span> {formatDiscoveryStatus(currentStatus)}</div>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">New Status</span><select className={inputClassName} disabled={busy} onChange={(event) => setTargetStatus(event.target.value as DiscoveryStatusValue)} value={targetStatus}>{options.map((option) => <option key={option.status} value={option.status}>{formatDiscoveryStatus(option.status)}{option.reasonRequired ? " — reason required" : ""}</option>)}</select></label>
    <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Reason {selected.reasonRequired ? "(required)" : "(optional)"}</span><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={10000} onChange={(event) => setReason(event.target.value)} value={reason} /></label>
    <p className="text-sm text-slate-600 dark:text-slate-400">Confirming will update the current internal workflow status and add an immutable history entry.</p>
    <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Changing…" : "Confirm status change"}</button></div>
  </form>;
}

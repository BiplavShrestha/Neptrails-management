"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { LoadingSkeleton, PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { ACTIVE_DISCOVERY_STATUSES, LEGACY_DISCOVERY_STATUSES, formatWorkflowStatus } from "@/lib/discovery-workflow";
import { readViewState, useHydrated, useRememberedScroll, viewChoice, viewFields, viewPage, viewText, writeViewState } from "@/lib/view-state";
import { getErrorMessage, InlineError, inputClassName, ManagementDialog, primaryButtonClassName, requestJson, secondaryButtonClassName } from "./management-shared";

type Row = {
  discoveryId: string; originalStatus: string; state: string; version: number;
  discovery: { id: string; fid: number; propertyName: string | null; name: string | null; status: string; updatedAt: string; address: string | null };
};
type Detail = Row & {
  decisions: Array<{ id: string; version: number; action: string; previousStatus: string; newStatus: string; reason: string | null; reviewerName: string | null; reviewerId: string | null; decidedAt: string }>;
  discovery: Row["discovery"] & {
    details: string | null;
    statusHistory: Array<{ id: string; previousStatus: string | null; newStatus: string; reason: string | null; changedAt: string; changedBy: { name: string } | null }>;
    contactLogs?: Array<{ id: string; contactedAt: string; contactMode: string; outcome: string | null; purpose: string | null; details: string | null }>;
  };
};
type Result = { records: Row[]; total: number; page: number; totalPages: number };
const states = { PENDING: "Pending review", REVIEWED: "Reviewed / corrections", AUTOMATIC: "Automatic mappings", EXCLUDED: "Excluded / restore" };

export function WorkflowMigrationReview({ initialState = "PENDING", userId }: { initialState?: string; userId: string }) {
  const viewKey = `neptrails:view:${userId}:migration-review`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => {
    const fallback = { state: initialState, search: "", originalStatus: "", page: 1 };
    if (typeof window !== "undefined" && window.location.search) return fallback;
    return readViewState(viewKey, fallback, (value) => {
      const saved = viewFields(value);
      return { state: viewChoice(saved.state, ["PENDING", "REVIEWED", "AUTOMATIC", "EXCLUDED"], "PENDING"), search: viewText(saved.search), originalStatus: viewChoice(saved.originalStatus, ["", "DISCOVERED", ...LEGACY_DISCOVERY_STATUSES], ""), page: viewPage(saved.page) };
    });
  });
  const [state, setState] = useState(rememberedView.state);
  const [search, setSearch] = useState(rememberedView.search);
  const [originalStatus, setOriginalStatus] = useState(rememberedView.originalStatus);
  const [page, setPage] = useState(rememberedView.page);
  const [result, setResult] = useState<Result | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [status, setStatus] = useState<string>("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { state, search, originalStatus, page });
  }, [hydrated, viewKey, state, search, originalStatus, page]);
  useRememberedScroll(viewKey, hydrated && !loading);
  const load = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ state, page: String(page) });
    if (search.trim()) params.set("search", search.trim());
    if (originalStatus) params.set("originalStatus", originalStatus);
    const body = await requestJson<Result>(`/api/discoveries/migration-review?${params}`, { cache: "no-store", signal });
    return body;
  }, [state, page, search, originalStatus]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then((body) => {
      if (!controller.signal.aborted) { setResult(body); setError(null); }
    }).catch((e) => {
      if (!controller.signal.aborted) setError(getErrorMessage(e, "Unable to load migration reviews."));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load, retryKey]);
  async function open(row: Row) {
    setBusy(true); setError(null);
    try {
      const body = await requestJson<Detail>(`/api/discoveries/migration-review/${row.discoveryId}`, { cache: "no-store" });
      setDetail(body); setReason("");
      setStatus(ACTIVE_DISCOVERY_STATUSES.some((value) => value === body.discovery.status) ? body.discovery.status : "");
    } catch (e) { setError(getErrorMessage(e, "Unable to load the review.")); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true); setError(null);
    try {
      await requestJson(`/api/discoveries/migration-review/${detail.discoveryId}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason: reason.trim() || null, expectedVersion: detail.version,
          expectedStatus: detail.discovery.status, expectedUpdatedAt: detail.discovery.updatedAt, action: detail.state === "PENDING" ? "assign" : detail.state === "EXCLUDED" ? "restore" : "correct" }),
      });
      setDetail(null);
      const refreshed = await load(); setResult(refreshed);
      if (page > Math.max(1, refreshed.totalPages)) { setLoading(true); setPage(Math.max(1, refreshed.totalPages)); }
    } catch (e) { setError(getErrorMessage(e, "Unable to save the migration decision.")); }
    finally { setBusy(false); }
  }
  if (!hydrated) return <PageLoadingSkeleton label="Restoring Migration Review view…" />;

  return <PageContainer>
    <PageHeader title="Migration Review" eyebrow="Admin" description="Assign ambiguous records to the four-state workflow. Original classifications and every decision remain available." />
    <div className="mt-6 grid gap-3 md:grid-cols-3">
      <label>Review list<select className={inputClassName} value={state} onChange={(e) => { setLoading(true); setState(e.target.value); setPage(1); }}>{Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Search<input className={inputClassName} maxLength={500} placeholder="Name, phone or FID" value={search} onChange={(e) => { setLoading(true); setSearch(e.target.value); setPage(1); }} /></label>
      <label>Previous status<select className={inputClassName} value={originalStatus} onChange={(e) => { setLoading(true); setOriginalStatus(e.target.value); setPage(1); }}><option value="">All previous statuses</option>{["DISCOVERED", ...LEGACY_DISCOVERY_STATUSES].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    </div>
    {error && !detail ? <div className="mt-6"><InlineError message={error} /><button className={secondaryButtonClassName} onClick={() => { setLoading(true); setRetryKey((value) => value + 1); }} type="button">Retry loading reviews</button></div> : null}
    {loading ? <LoadingSkeleton className="mt-6" label="Loading migration reviews…" rows={5} /> : error && !detail ? null : <div className="mt-6 space-y-3">{result?.records.map((row) => <article className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800" key={row.discoveryId}>
      <div><h2 className="font-semibold">{row.discovery.propertyName || row.discovery.name || "Unnamed Discovery"} · FID {row.discovery.fid}</h2><p className="text-sm">Original: {row.originalStatus} · Current: {formatWorkflowStatus(row.discovery.status)}</p><p className="text-sm text-slate-500">{row.discovery.address}</p></div>
      <button className={secondaryButtonClassName} disabled={busy} onClick={() => void open(row)}>{row.state === "PENDING" ? "Review" : row.state === "EXCLUDED" ? "Review restoration" : "History / correct"}</button>
    </article>)}{result?.records.length === 0 ? <p>No records match this review list.</p> : null}</div>}
    <div className="mt-6 flex items-center gap-4"><button className={secondaryButtonClassName} disabled={page === 1 || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</button><span>Page {page} of {Math.max(1, result?.totalPages ?? 1)} · {result?.total ?? 0} records</span><button className={secondaryButtonClassName} disabled={loading || page >= (result?.totalPages ?? 1)} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</button></div>
    {detail ? <ManagementDialog title={`Review FID ${detail.discovery.fid}`} description="The original status and earlier decisions cannot be overwritten." busy={busy} onClose={() => { if (!busy) setDetail(null); }}>
      <div className="mt-4 space-y-4">
        <p><strong>{detail.discovery.propertyName || detail.discovery.name}</strong><br />Original: {detail.originalStatus}<br />Current: {formatWorkflowStatus(detail.discovery.status)}</p>
        <p className="whitespace-pre-wrap">{detail.discovery.details}</p>
        <Link className="underline" href={`/app/discoveries/${detail.discoveryId}`}>Open Discovery details</Link>
        <details><summary className="cursor-pointer font-semibold">Migration decisions ({detail.decisions.length})</summary>{detail.decisions.map((d) => <p className="my-3 whitespace-pre-wrap text-sm" key={d.id}>{d.action}: {formatWorkflowStatus(d.previousStatus)} → {formatWorkflowStatus(d.newStatus)}<br />{d.reviewerName ?? "Automatic migration"}{d.reviewerId ? ` (${d.reviewerId})` : ""} · {new Date(d.decidedAt).toLocaleString()}<br />{d.reason}</p>)}</details>
        <details><summary className="cursor-pointer font-semibold">Status history ({detail.discovery.statusHistory.length})</summary>{detail.discovery.statusHistory.map((h) => <p className="my-3 whitespace-pre-wrap text-sm" key={h.id}>{h.previousStatus ?? "Initial"} → {h.newStatus}<br />{h.changedBy?.name ?? "System / historical"} · {new Date(h.changedAt).toLocaleString()}<br />{h.reason}</p>)}</details>
        {detail.discovery.contactLogs ? <details><summary className="cursor-pointer font-semibold">Contact history ({detail.discovery.contactLogs.length})</summary>{detail.discovery.contactLogs.map((c) => <p className="my-3 whitespace-pre-wrap text-sm" key={c.id}>{new Date(c.contactedAt).toLocaleString()} · {c.contactMode}<br />Feedback: {c.outcome ?? "—"}<br />{c.purpose}<br />{c.details}</p>)}</details> : null}
        <form className="space-y-4 border-t pt-4" onSubmit={save}>
          {error ? <InlineError message={error} /> : null}
          {detail.state === "EXCLUDED" ? <p className="text-amber-700">Restoring explicitly returns this excluded record to the active workflow.</p> : null}
          <label className="block">New workflow state<select className={inputClassName} required disabled={busy} value={status} onChange={(e) => setStatus(e.target.value)}><option value="" disabled>Choose a workflow state</option>{ACTIVE_DISCOVERY_STATUSES.map((value) => <option key={value} value={value}>{formatWorkflowStatus(value)}</option>)}</select></label>
          <label className="block">Reason (optional)<textarea className={inputClassName} maxLength={10000} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button className={primaryButtonClassName} disabled={busy || !status} type="submit">{busy ? "Saving…" : detail.state === "EXCLUDED" ? "Restore to workflow" : detail.state === "PENDING" ? "Approve assignment" : "Record correction"}</button>
        </form>
      </div>
    </ManagementDialog> : null}
  </PageContainer>;
}

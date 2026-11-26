"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { readViewState, useHydrated, useRememberedScroll, viewChoice, viewDate, viewFields, viewPage, viewText, writeViewState } from "@/lib/view-state";

import {
  PageContainer,
  PageHeader,
} from "@/components/app-shell/page-primitives";
import {
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  PaginationControls,
  requestJson,
  secondaryButtonClassName,
} from "@/components/discovery/management-shared";

type DeletedItem = {
  id: string;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  deletedAt: string;
  purgeAfter: string;
  recoverable: boolean;
  restoreAvailable: boolean;
  deletedBy: { id: string; name: string; email: string } | null;
  group: {
    id: string;
    groupType: string;
    description: string | null;
    memberCount: number;
  } | null;
};

type DeletedItemsResponse = {
  deletedItems: DeletedItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filterOptions: {
    entityTypes: string[];
    deletedBy: { id: string; name: string; email: string }[];
  };
  serverNow: string;
};

const EMPTY_RESPONSE: DeletedItemsResponse = {
  deletedItems: [],
  pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
  filterOptions: { entityTypes: [], deletedBy: [] },
  serverNow: new Date(0).toISOString(),
};

export function DeletedItems({ userId }: { userId: string }) {
  const viewKey = `neptrails:view:${userId}:deleted-items`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, { page: 1, searchDraft: "", search: "", entityType: "", deletedById: "", dateFrom: "", dateTo: "", recoveryState: "all" }, (value) => {
    const saved = viewFields(value);
    return { page: viewPage(saved.page), searchDraft: viewText(saved.searchDraft), search: viewText(saved.search), entityType: viewText(saved.entityType), deletedById: viewText(saved.deletedById), dateFrom: viewDate(saved.dateFrom), dateTo: viewDate(saved.dateTo), recoveryState: viewChoice(saved.recoveryState, ["all", "recoverable", "expired"], "all") };
  }));
  const [response, setResponse] = useState(EMPTY_RESPONSE);
  const [responseReceivedAt, setResponseReceivedAt] = useState(0);
  const [clock, setClock] = useState(0);
  const [page, setPage] = useState(rememberedView.page);
  const [searchDraft, setSearchDraft] = useState(rememberedView.searchDraft);
  const [search, setSearch] = useState(rememberedView.search);
  const [entityType, setEntityType] = useState(rememberedView.entityType);
  const [deletedById, setDeletedById] = useState(rememberedView.deletedById);
  const [dateFrom, setDateFrom] = useState(rememberedView.dateFrom);
  const [dateTo, setDateTo] = useState(rememberedView.dateTo);
  const [recoveryState, setRecoveryState] = useState(rememberedView.recoveryState);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<DeletedItem | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { page, searchDraft, search, entityType, deletedById, dateFrom, dateTo, recoveryState });
  }, [hydrated, viewKey, page, searchDraft, search, entityType, deletedById, dateFrom, dateTo, recoveryState]);
  useRememberedScroll(viewKey, hydrated && !isLoading);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      recoveryState,
    });
    if (search) query.set("search", search);
    if (entityType) query.set("entityType", entityType);
    if (deletedById) query.set("deletedById", deletedById);
    if (dateFrom) query.set("dateFrom", startOfLocalDate(dateFrom));
    if (dateTo) query.set("dateTo", endOfLocalDate(dateTo));

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const body = await requestJson<DeletedItemsResponse>(
          `/api/deleted-items?${query.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (body.pagination.totalPages > 0 && page > body.pagination.totalPages) {
          setPage(body.pagination.totalPages);
          return;
        }
        const receivedAt = Date.now();
        setResponse(body);
        setResponseReceivedAt(receivedAt);
        setClock(receivedAt);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Deleted Items."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [dateFrom, dateTo, deletedById, entityType, page, recoveryState, refreshKey, search]);

  const displayedItems = useMemo(() => {
    const displayedGroups = new Set<string>();
    return response.deletedItems.filter((item) => {
      if (!item.group) return true;
      if (displayedGroups.has(item.group.id)) return false;
      displayedGroups.add(item.group.id);
      return true;
    });
  }, [response.deletedItems]);
  const currentServerTime =
    new Date(response.serverNow).getTime() +
    Math.max(0, clock - responseReceivedAt);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function reset() {
    setSearchDraft("");
    setSearch("");
    setEntityType("");
    setDeletedById("");
    setDateFrom("");
    setDateTo("");
    setRecoveryState("all");
    setPage(1);
  }

  async function restore() {
    if (!restoring) return;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      await requestJson(
        `/api/deleted-items/${encodeURIComponent(restoring.id)}/restore`,
        { method: "POST" },
      );
      setNotice(
        restoring.group
          ? `Restored ${restoring.group.memberCount} grouped records.`
          : `Restored ${restoring.entityLabel ?? restoring.entityType}.`,
      );
      setRestoring(null);
      setRefreshKey((value) => value + 1);
    } catch (restoreFailure) {
      setRestoreError(
        getErrorMessage(restoreFailure, "Unable to restore this Deleted Item."),
      );
    } finally {
      setIsRestoring(false);
    }
  }

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Deleted Items view…" />;

  return (
    <PageContainer>
      <PageHeader
        description="Recover supported records during their 30-day retention window. Expired items remain listed until a separately controlled purge is invoked."
        eyebrow="Admin"
        title="Deleted Items"
      />
      {notice ? <p aria-live="polite" className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">{notice}</p> : null}
      {error ? <div className="mt-6"><InlineError message={error} /></div> : null}

      <form className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm" onSubmit={applySearch}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <Field label="Search"><input className={inputClassName} maxLength={500} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Label, entity, or ID" value={searchDraft} /></Field>
          <Field label="Entity"><select className={inputClassName} onChange={(event) => { setEntityType(event.target.value); setPage(1); }} value={entityType}><option value="">All entities</option>{response.filterOptions.entityTypes.map((type) => <option key={type} value={type}>{formatEntityType(type)}</option>)}</select></Field>
          <Field label="Deleted By"><select className={inputClassName} onChange={(event) => { setDeletedById(event.target.value); setPage(1); }} value={deletedById}><option value="">All users</option>{response.filterOptions.deletedBy.map((user) => <option key={user.id} value={user.id}>{user.name} ({user.email})</option>)}</select></Field>
          <Field label="Recovery State"><select className={inputClassName} onChange={(event) => { setRecoveryState(event.target.value); setPage(1); }} value={recoveryState}><option value="all">All states</option><option value="recoverable">Recoverable</option><option value="expired">Expired</option></select></Field>
          <div className="grid grid-cols-2 gap-2"><Field label="From"><input className={inputClassName} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} type="date" value={dateFrom} /></Field><Field label="To"><input className={inputClassName} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} type="date" value={dateTo} /></Field></div>
        </div>
        <div className="mt-4 flex gap-3 border-t border-slate-200 dark:border-slate-800 pt-4"><button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" type="submit">Apply Search</button><button className={secondaryButtonClassName} onClick={reset} type="button">Reset</button></div>
      </form>

      <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400"><tr><th className="px-4 py-3">Entity</th><th className="px-4 py-3">Deleted By</th><th className="px-4 py-3">Deleted At</th><th className="px-4 py-3">Recovery Deadline</th><th className="px-4 py-3">State</th><th className="px-4 py-3">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{displayedItems.map((item) => {
              const beforeDeadline = currentServerTime < new Date(item.purgeAfter).getTime();
              const recoverable = item.recoverable && beforeDeadline;
              const restoreAvailable = item.restoreAvailable && beforeDeadline;
              return <tr className="align-top" key={item.group?.id ?? item.id}><td className="px-4 py-4"><p className="font-semibold text-slate-950 dark:text-slate-100">{formatEntityType(item.entityType)}</p><p className="mt-1 text-slate-700 dark:text-slate-300">{item.entityLabel ?? "Unnamed record"}</p><p className="mt-1 break-all font-mono text-xs text-slate-500 dark:text-slate-400">{item.entityId}</p>{item.group ? <p className="mt-2 rounded-lg bg-indigo-50 dark:bg-indigo-950 px-2 py-1 text-xs font-medium text-indigo-800 dark:text-indigo-300">{item.group.description ?? item.group.groupType} · {item.group.memberCount} related recoverable records</p> : null}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{item.deletedBy ? <><p className="font-medium">{item.deletedBy.name}</p><p className="text-xs">{item.deletedBy.email}</p></> : "Unavailable user"}</td><td className="whitespace-nowrap px-4 py-4 text-slate-700 dark:text-slate-300">{formatDateTime(item.deletedAt)}</td><td className="whitespace-nowrap px-4 py-4 text-slate-700 dark:text-slate-300">{formatDateTime(item.purgeAfter)}</td><td className="px-4 py-4">{recoverable ? <><span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">Recoverable</span><p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{formatRemaining(currentServerTime, item.purgeAfter)}</p></> : <span className="font-semibold text-red-700 dark:text-red-300">Expired / no longer recoverable</span>}</td><td className="px-4 py-4">{restoreAvailable ? <button className={secondaryButtonClassName} onClick={() => { setRestoreError(null); setRestoring(item); }} type="button">{item.group ? "Restore Group" : "Restore"}</button> : <span className="text-xs text-slate-500 dark:text-slate-400">Restore unavailable</span>}</td></tr>;
            })}</tbody>
          </table>
        </div>
        {isLoading ? <p role="status" className="border-t border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-600 dark:text-slate-400">Loading Deleted Items…</p> : displayedItems.length === 0 ? <p className="border-t border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-600 dark:text-slate-400">No Deleted Items match these filters.</p> : null}
        <PaginationControls disabled={isLoading} onPageChange={setPage} page={response.pagination.page} total={response.pagination.total} totalPages={response.pagination.totalPages} />
      </section>

      {restoring ? <ManagementDialog busy={isRestoring} description="Restoration preserves the existing record identity and business state." onClose={() => { if (!isRestoring) setRestoring(null); }} title={restoring.group ? "Restore deletion group" : "Restore Deleted Item"}><div className="mt-5"><p className="text-sm text-slate-700 dark:text-slate-300">Restore <strong>{restoring.entityLabel ?? restoring.entityType}</strong>{restoring.group ? ` and all ${restoring.group.memberCount} grouped records` : ""}?</p>{restoreError ? <div className="mt-4"><InlineError message={restoreError} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={isRestoring} onClick={() => setRestoring(null)} type="button">Cancel</button><button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={isRestoring} onClick={() => void restore()} type="button">{isRestoring ? "Restoring…" : restoring.group ? "Restore Group" : "Restore"}</button></div></div></ManagementDialog> : null}
    </PageContainer>
  );
}

function Field({ children, label }: { children: React.ReactNode; label: string }) { return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>; }
function startOfLocalDate(value: string) { return new Date(`${value}T00:00:00.000`).toISOString(); }
function endOfLocalDate(value: string) { return new Date(`${value}T23:59:59.999`).toISOString(); }
function formatDateTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
function formatEntityType(value: string) { return value.replace(/([a-z])([A-Z])/g, "$1 $2"); }
function formatRemaining(serverNow: number, deadline: string) { const remaining = new Date(deadline).getTime() - serverNow; if (remaining <= 0) return "Recovery window expired"; const days = Math.floor(remaining / 86_400_000); const hours = Math.floor((remaining % 86_400_000) / 3_600_000); return `${days}d ${hours}h remaining`; }

"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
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
  PaginationControls,
  requestJson,
  secondaryButtonClassName,
} from "@/components/discovery/management-shared";

type SafeJson =
  | null
  | boolean
  | number
  | string
  | SafeJson[]
  | { [key: string]: SafeJson };

type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  actor: { id: string; name: string; email: string } | null;
  oldValue: SafeJson;
  newValue: SafeJson;
  metadata: SafeJson;
  createdAt: string;
};

type AuditListResponse = {
  auditLogs: AuditLog[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filterOptions: {
    actions: string[];
    entityTypes: string[];
    actors: { id: string; name: string; email: string }[];
  };
};

type Filters = {
  search: string;
  action: string;
  entityType: string;
  actorId: string;
  entityId: string;
  dateFrom: string;
  dateTo: string;
  sortBy: "createdAt" | "action" | "entityType";
  sortOrder: "asc" | "desc";
};

const DEFAULT_FILTERS: Filters = {
  search: "",
  action: "",
  entityType: "",
  actorId: "",
  entityId: "",
  dateFrom: "",
  dateTo: "",
  sortBy: "createdAt",
  sortOrder: "desc",
};

const EMPTY_RESPONSE: AuditListResponse = {
  auditLogs: [],
  pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
  filterOptions: { actions: [], entityTypes: [], actors: [] },
};

function parseAuditFilters(value: unknown): Filters {
  const saved = viewFields(value);
  return {
    search: viewText(saved.search), action: viewText(saved.action), entityType: viewText(saved.entityType),
    actorId: viewText(saved.actorId), entityId: viewText(saved.entityId),
    dateFrom: viewDate(saved.dateFrom), dateTo: viewDate(saved.dateTo),
    sortBy: viewChoice(saved.sortBy, ["createdAt", "action", "entityType"], "createdAt"),
    sortOrder: viewChoice(saved.sortOrder, ["asc", "desc"], "desc"),
  };
}

export function AuditViewer({ userId }: { userId: string }) {
  const viewKey = `neptrails:view:${userId}:audit`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, { draft: DEFAULT_FILTERS, filters: DEFAULT_FILTERS, page: 1, pageSize: 20 }, (value) => {
    const saved = viewFields(value);
    return { draft: parseAuditFilters(saved.draft), filters: parseAuditFilters(saved.filters), page: viewPage(saved.page), pageSize: saved.pageSize === 50 || saved.pageSize === 100 ? saved.pageSize : 20 };
  }));
  const [response, setResponse] = useState<AuditListResponse>(EMPTY_RESPONSE);
  const [draft, setDraft] = useState<Filters>(rememberedView.draft);
  const [filters, setFilters] = useState<Filters>(rememberedView.filters);
  const [page, setPage] = useState(rememberedView.page);
  const [pageSize, setPageSize] = useState(rememberedView.pageSize);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { draft, filters, page, pageSize });
  }, [hydrated, viewKey, draft, filters, page, pageSize]);
  useRememberedScroll(viewKey, hydrated && !isLoading);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    });
    setOptionalQuery(query, "search", filters.search);
    setOptionalQuery(query, "action", filters.action);
    setOptionalQuery(query, "entityType", filters.entityType);
    setOptionalQuery(query, "actorId", filters.actorId);
    setOptionalQuery(query, "entityId", filters.entityId);
    if (filters.dateFrom) {
      query.set("dateFrom", startOfLocalDate(filters.dateFrom));
    }
    if (filters.dateTo) {
      query.set("dateTo", endOfLocalDate(filters.dateTo));
    }

    async function loadAuditLogs() {
      setIsLoading(true);
      setError(null);
      try {
        const body = await requestJson<AuditListResponse>(
          `/api/audit?${query.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (
          body.pagination.totalPages > 0 &&
          page > body.pagination.totalPages
        ) {
          setPage(body.pagination.totalPages);
          return;
        }
        setResponse(body);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Audit entries."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadAuditLogs();
    return () => controller.abort();
  }, [filters, page, pageSize]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters({
      ...draft,
      search: draft.search.trim(),
      entityId: draft.entityId.trim(),
    });
  }

  function resetFilters() {
    setDraft(DEFAULT_FILTERS);
    setFilters(DEFAULT_FILTERS);
    setPage(1);
  }

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Audit view…" />;

  return (
    <PageContainer>
      <PageHeader
        description="Review append-only system activity. Sensitive JSON keys are redacted and unusually large values are explicitly truncated for safe display."
        eyebrow="Admin"
        title="Audit"
      />

      <form
        className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm"
        onSubmit={applyFilters}
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Search">
            <input
              className={inputClassName}
              maxLength={500}
              onChange={(event) =>
                setDraft((value) => ({ ...value, search: event.target.value }))
              }
              placeholder="Action, entity label, or entity ID"
              value={draft.search}
            />
          </Field>
          <Field label="Action">
            <select
              className={inputClassName}
              onChange={(event) =>
                setDraft((value) => ({ ...value, action: event.target.value }))
              }
              value={draft.action}
            >
              <option value="">All actions</option>
              {response.filterOptions.actions.map((action) => (
                <option key={action} value={action}>{action}</option>
              ))}
            </select>
          </Field>
          <Field label="Entity Type">
            <select
              className={inputClassName}
              onChange={(event) =>
                setDraft((value) => ({ ...value, entityType: event.target.value }))
              }
              value={draft.entityType}
            >
              <option value="">All entity types</option>
              {response.filterOptions.entityTypes.map((entityType) => (
                <option key={entityType} value={entityType}>{entityType}</option>
              ))}
            </select>
          </Field>
          <Field label="Actor">
            <select
              className={inputClassName}
              onChange={(event) =>
                setDraft((value) => ({ ...value, actorId: event.target.value }))
              }
              value={draft.actorId}
            >
              <option value="">All actors</option>
              {response.filterOptions.actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name} ({actor.email})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Entity ID">
            <input
              className={inputClassName}
              maxLength={500}
              onChange={(event) =>
                setDraft((value) => ({ ...value, entityId: event.target.value }))
              }
              value={draft.entityId}
            />
          </Field>
          <Field label="From Date">
            <input
              className={inputClassName}
              onChange={(event) =>
                setDraft((value) => ({ ...value, dateFrom: event.target.value }))
              }
              type="date"
              value={draft.dateFrom}
            />
          </Field>
          <Field label="To Date">
            <input
              className={inputClassName}
              onChange={(event) =>
                setDraft((value) => ({ ...value, dateTo: event.target.value }))
              }
              type="date"
              value={draft.dateTo}
            />
          </Field>
          <Field label="Sort">
            <div className="grid grid-cols-2 gap-2">
              <select
                className={inputClassName}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    sortBy: event.target.value as Filters["sortBy"],
                  }))
                }
                value={draft.sortBy}
              >
                <option value="createdAt">Time</option>
                <option value="action">Action</option>
                <option value="entityType">Entity Type</option>
              </select>
              <select
                className={inputClassName}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    sortOrder: event.target.value as Filters["sortOrder"],
                  }))
                }
                value={draft.sortOrder}
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </div>
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            Rows
            <select
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5"
              onChange={(event) => {
                setPage(1);
                setPageSize(Number(event.target.value));
              }}
              value={pageSize}
            >
              <option value="20">20</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </label>
          <div className="flex gap-3">
            <button className={secondaryButtonClassName} onClick={resetFilters} type="button">
              Reset
            </button>
            <button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800" type="submit">
              Apply Filters
            </button>
          </div>
        </div>
      </form>

      {error ? <div className="mt-6"><InlineError message={error} /></div> : null}

      <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Time</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Entity</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {response.auditLogs.map((entry) => (
                <AuditRow entry={entry} key={entry.id} />
              ))}
            </tbody>
          </table>
        </div>
        {isLoading ? (
          <p className="border-t border-slate-200 dark:border-slate-800 px-4 py-8 text-center text-sm text-slate-600 dark:text-slate-400" role="status">
            Loading Audit entries…
          </p>
        ) : response.auditLogs.length === 0 ? (
          <p className="border-t border-slate-200 dark:border-slate-800 px-4 py-8 text-center text-sm text-slate-600 dark:text-slate-400">
            No Audit entries match these filters.
          </p>
        ) : null}
        <PaginationControls
          disabled={isLoading}
          onPageChange={setPage}
          page={response.pagination.page}
          total={response.pagination.total}
          totalPages={response.pagination.totalPages}
        />
      </section>
    </PageContainer>
  );
}

function AuditRow({ entry }: { entry: AuditLog }) {
  const discoveryHref =
    entry.entityType === "Discovery" && isUuid(entry.entityId)
      ? `/app/discoveries/${entry.entityId}`
      : null;

  return (
    <tr className="align-top">
      <td className="whitespace-nowrap px-4 py-4 text-slate-600 dark:text-slate-400">
        {formatDateTime(entry.createdAt)}
      </td>
      <td className="px-4 py-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
        {entry.action}
      </td>
      <td className="px-4 py-4 text-slate-700 dark:text-slate-300">
        <p className="font-medium text-slate-900 dark:text-slate-100">{entry.entityType}</p>
        {entry.entityLabel ? <p>{entry.entityLabel}</p> : null}
        {discoveryHref ? (
          <Link className="text-emerald-700 dark:text-emerald-300 underline-offset-2 hover:underline" href={discoveryHref}>
            {entry.entityId}
          </Link>
        ) : entry.entityId ? (
          <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{entry.entityId}</p>
        ) : null}
      </td>
      <td className="px-4 py-4 text-slate-700 dark:text-slate-300">
        {entry.actor ? (
          <><p className="font-medium text-slate-900 dark:text-slate-100">{entry.actor.name}</p><p className="break-all text-xs">{entry.actor.email}</p></>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">System or unavailable user</span>
        )}
      </td>
      <td className="px-4 py-4">
        <details className="min-w-72 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
          <summary className="cursor-pointer font-semibold text-emerald-800 dark:text-emerald-300">Inspect JSON</summary>
          <div className="mt-3 space-y-3">
            <JsonBlock label="Old Value" value={entry.oldValue} />
            <JsonBlock label="New Value" value={entry.newValue} />
            <JsonBlock label="Metadata" value={entry.metadata} />
          </div>
        </details>
      </td>
    </tr>
  );
}

function JsonBlock({ label, value }: { label: string; value: SafeJson }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">{label}</p>
      <pre className="mt-1 max-h-72 max-w-xl overflow-auto rounded-lg bg-slate-950 p-3 text-xs leading-5 text-slate-100">
        {value === null ? "No data recorded" : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>;
}

function setOptionalQuery(query: URLSearchParams, key: string, value: string) {
  if (value) query.set(key, value);
}

function startOfLocalDate(value: string) {
  return new Date(`${value}T00:00:00.000`).toISOString();
}

function endOfLocalDate(value: string) {
  return new Date(`${value}T23:59:59.999`).toISOString();
}

function isUuid(value: string | null): value is string {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

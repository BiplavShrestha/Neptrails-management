"use client";

import Link from "next/link";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { LoadingSkeleton, PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { readViewState, useHydrated, useRememberedScroll, viewChoice, viewFields, viewPage, viewText, writeViewState } from "@/lib/view-state";
import {
  PageContainer,
  PageHeader,
} from "@/components/app-shell/page-primitives";

import {
  dangerButtonClassName,
  formatDate,
  getErrorMessage,
  getFieldError,
  InlineError,
  inputClassName,
  ManagementDialog,
  PaginationControls,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
  StatusBadge,
} from "./management-shared";
import { getDiscoveryTypeChanges as getDiscoveryTrailRouteChanges } from "./management-form-values";

const PAGE_SIZE = 20;

export type DiscoveryTrailRouteSummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type TypeListResponse = {
  routes: DiscoveryTrailRouteSummary[];
  pagination: Pagination;
};

type TypeResponse = {
  route: DiscoveryTrailRouteSummary;
};

type TypePayload = {
  name?: string;
  slug?: string;
  description?: string | null;
};

type DialogState =
  | { kind: "create" }
  | { kind: "edit" | "toggle"; type: DiscoveryTrailRouteSummary }
  | null;

type DiscoveryTrailRouteManagementProps = {
  permissions: readonly string[];
  userId: string;
};

export function DiscoveryTrailRouteManagement({
  permissions,
  userId,
}: DiscoveryTrailRouteManagementProps) {
  const viewKey = `neptrails:view:${userId}:trail-routes`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, { page: 1, searchDraft: "", search: "", status: "all", sort: "name:asc" }, (value) => {
    const saved = viewFields(value);
    return { page: viewPage(saved.page), searchDraft: viewText(saved.searchDraft), search: viewText(saved.search), status: viewChoice(saved.status, ["all", "active", "inactive"], "all"), sort: viewChoice(saved.sort, ["name:asc", "name:desc", "createdAt:desc", "updatedAt:desc", "isActive:desc"], "name:asc") };
  }));
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const canCreate = permissionSet.has("AREA_CREATE");
  const canEdit = permissionSet.has("AREA_EDIT");
  const canDisable = permissionSet.has("AREA_DISABLE");

  const [types, setTypes] = useState<DiscoveryTrailRouteSummary[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(rememberedView.page);
  const [searchDraft, setSearchDraft] = useState(rememberedView.searchDraft);
  const [search, setSearch] = useState(rememberedView.search);
  const [status, setStatus] = useState(rememberedView.status);
  const [sort, setSort] = useState(rememberedView.sort);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<unknown>(null);
  const [isMutating, setIsMutating] = useState(false);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { page, searchDraft, search, status, sort });
  }, [hydrated, viewKey, page, searchDraft, search, status, sort]);
  useRememberedScroll(viewKey, hydrated && !isLoading);

  useEffect(() => {
    const controller = new AbortController();
    const [sortBy, sortOrder] = sort.split(":");
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      status,
      sortBy,
      sortOrder,
    });
    if (search) query.set("search", search);

    async function loadTypes() {
      setIsLoading(true);
      setPageError(null);

      try {
        const body = await requestJson<TypeListResponse>(
          `/api/discovery-trail-routes?${query.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );

        if (body.pagination.totalPages > 0 && page > body.pagination.totalPages) {
          setPage(body.pagination.totalPages);
          return;
        }

        setTypes(body.routes);
        setPagination(body.pagination);
      } catch (error) {
        if (!controller.signal.aborted) {
          setPageError(getErrorMessage(error, "Unable to load Trail Routes."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadTypes();
    return () => controller.abort();
  }, [page, refreshKey, search, sort, status]);

  const closeDialog = useCallback(() => {
    if (!isMutating) {
      setDialog(null);
      setDialogError(null);
    }
  }, [isMutating]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function resetFilters() {
    setSearchDraft("");
    setSearch("");
    setStatus("all");
    setSort("name:asc");
    setPage(1);
  }

  function finishMutation(message: string) {
    setDialog(null);
    setDialogError(null);
    setNotice(message);
    setRefreshKey((value) => value + 1);
  }

  async function saveType(payload: TypePayload) {
    setIsMutating(true);
    setDialogError(null);
    setNotice(null);

    try {
      if (dialog?.kind === "edit") {
        await requestJson<TypeResponse>(
          `/api/discovery-trail-routes/${encodeURIComponent(dialog.type.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        finishMutation(`Updated ${payload.name ?? dialog.type.name}.`);
      } else {
        await requestJson<TypeResponse>("/api/discovery-trail-routes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        finishMutation(`Created ${payload.name ?? "Trail Route"}.`);
      }
    } catch (error) {
      setDialogError(error);
    } finally {
      setIsMutating(false);
    }
  }

  async function toggleType(target: DiscoveryTrailRouteSummary) {
    setIsMutating(true);
    setDialogError(null);
    setNotice(null);

    try {
      const action = target.isActive ? "disable" : "enable";
      await requestJson<TypeResponse>(
        `/api/discovery-trail-routes/${encodeURIComponent(target.id)}/${action}`,
        { method: "POST" },
      );
      finishMutation(
        `${target.isActive ? "Deactivated" : "Activated"} ${target.name}.`,
      );
    } catch (error) {
      setDialogError(error);
    } finally {
      setIsMutating(false);
    }
  }

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Trail Routes view…" />;

  return (
    <PageContainer>
      <PageHeader
        actions={
          canCreate ? (
            <button
              className={primaryButtonClassName}
              onClick={() => {
                setDialogError(null);
                setDialog({ kind: "create" });
              }}
              type="button"
            >
              Create Trail Route
            </button>
          ) : null
        }
        description="Manage shared trail routes and connect them to properties. A property can belong to multiple routes. Deactivated routes keep their existing connections."
        eyebrow="Discovery setup"
        title="Trail Routes"
      />

      {notice ? (
        <p
          aria-live="polite"
          className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
          role="status"
        >
          {notice}
        </p>
      ) : null}
      {pageError ? (
        <div className="mt-6"><InlineError message={pageError} /></div>
      ) : null}

      <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <form
          className="grid gap-4 border-b border-slate-200 dark:border-slate-800 p-4 md:grid-cols-2 xl:grid-cols-[minmax(16rem,1fr)_12rem_13rem_auto] xl:items-end"
          onSubmit={applySearch}
        >
          <label>
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Search Trail Routes</span>
            <input
              className={inputClassName}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search by name"
              type="search"
              value={searchDraft}
            />
          </label>
          <label>
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Status</span>
            <select
              className={inputClassName}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              value={status}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Sort</span>
            <select
              className={inputClassName}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
              value={sort}
            >
              <option value="name:asc">Name A–Z</option>
              <option value="name:desc">Name Z–A</option>
              <option value="createdAt:desc">Newest first</option>
              <option value="updatedAt:desc">Recently updated</option>
              <option value="isActive:desc">Active first</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={primaryButtonClassName} type="submit">
              Search
            </button>
            <button
              className={secondaryButtonClassName}
              onClick={resetFilters}
              type="button"
            >
              Reset
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold" scope="col">Trail Route</th>
                <th className="px-4 py-3 font-semibold" scope="col">Slug</th>
                <th className="px-4 py-3 font-semibold" scope="col">Status</th>
                <th className="px-4 py-3 font-semibold" scope="col">Updated</th>
                <th className="px-4 py-3 text-right font-semibold" scope="col">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr><td className="px-4 py-10" colSpan={5}><LoadingSkeleton label="Loading Trail Routes…" rows={3} /></td></tr>
              ) : types.length === 0 ? (
                <tr><td className="px-4 py-10 text-center text-slate-500 dark:text-slate-400" colSpan={5}>No Trail Routes match the current filters.</td></tr>
              ) : (
                types.map((type) => (
                  <tr className="align-top" key={type.id}>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-slate-950 dark:text-slate-100">{type.name}</p>
                      <p className="mt-1 max-w-md text-sm leading-5 text-slate-600 dark:text-slate-400">
                        {type.description || "No description"}
                      </p>
                    </td>
                    <td className="px-4 py-4 font-mono text-xs text-slate-600 dark:text-slate-400">{type.slug}</td>
                    <td className="px-4 py-4"><StatusBadge isActive={type.isActive} /></td>
                    <td className="whitespace-nowrap px-4 py-4 text-slate-600 dark:text-slate-400">{formatDate(type.updatedAt)}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        {permissionSet.has("DISCOVERY_VIEW") ? <Link className={secondaryButtonClassName} href={`/app/discoveries?trailRouteId=${encodeURIComponent(type.id)}`}>View properties</Link> : null}
                        {canEdit ? (
                          <button
                            className={secondaryButtonClassName}
                            onClick={() => {
                              setDialogError(null);
                              setDialog({ kind: "edit", type });
                            }}
                            type="button"
                          >
                            Edit
                          </button>
                        ) : null}
                        {canDisable ? (
                          <button
                            className={type.isActive ? dangerButtonClassName : secondaryButtonClassName}
                            onClick={() => {
                              setDialogError(null);
                              setDialog({ kind: "toggle", type });
                            }}
                            type="button"
                          >
                            {type.isActive ? "Deactivate" : "Activate"}
                          </button>
                        ) : null}
                        {!canEdit && !canDisable ? <span className="text-slate-400">—</span> : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          disabled={isLoading}
          onPageChange={setPage}
          page={pagination.page}
          total={pagination.total}
          totalPages={pagination.totalPages}
        />
      </section>

      {dialog?.kind === "create" || dialog?.kind === "edit" ? (
        <ManagementDialog
          busy={isMutating}
          description="The slug changes only when you edit and submit the slug field."
          onClose={closeDialog}
          title={dialog.kind === "create" ? "Create Trail Route" : `Edit ${dialog.type.name}`}
        >
          <TypeForm
            busy={isMutating}
            error={dialogError}
            initialValue={dialog.kind === "edit" ? dialog.type : undefined}
            onCancel={closeDialog}
            onSubmit={saveType}
          />
        </ManagementDialog>
      ) : null}

      {dialog?.kind === "toggle" ? (
        <ManagementDialog
          busy={isMutating}
          description={
            dialog.type.isActive
              ? "Deactivation keeps the route and all existing Discovery references."
              : "Activation makes this route available for future assignment again."
          }
          onClose={closeDialog}
          title={`${dialog.type.isActive ? "Deactivate" : "Activate"} ${dialog.type.name}?`}
        >
          <div className="mt-6 space-y-5">
            {dialogError ? <InlineError message={getErrorMessage(dialogError, "Unable to update this route.")} /> : null}
            <div className="flex flex-wrap justify-end gap-3">
              <button className={secondaryButtonClassName} disabled={isMutating} onClick={closeDialog} type="button">Cancel</button>
              <button
                className={dialog.type.isActive ? dangerButtonClassName : primaryButtonClassName}
                disabled={isMutating}
                onClick={() => void toggleType(dialog.type)}
                type="button"
              >
                {isMutating ? "Saving…" : dialog.type.isActive ? "Deactivate Route" : "Activate Route"}
              </button>
            </div>
          </div>
        </ManagementDialog>
      ) : null}
    </PageContainer>
  );
}

type TypeFormProps = {
  busy: boolean;
  error: unknown;
  initialValue?: DiscoveryTrailRouteSummary;
  onCancel: () => void;
  onSubmit: (payload: TypePayload) => Promise<void>;
};

function TypeForm({
  busy,
  error,
  initialValue,
  onCancel,
  onSubmit,
}: TypeFormProps) {
  const [localError, setLocalError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") ?? "").trim(),
      slug: String(form.get("slug") ?? "").trim(),
      description: String(form.get("description") ?? "").trim() || null,
    };

    if (!initialValue) {
      void onSubmit(values);
      return;
    }

    const changes = getDiscoveryTrailRouteChanges(initialValue, values);

    if (Object.keys(changes).length === 0) {
      setLocalError("Make at least one change before saving.");
      return;
    }

    void onSubmit(changes);
  }

  return (
    <form className="mt-6 space-y-5" onSubmit={submit}>
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Name</span>
        <input autoFocus className={inputClassName} defaultValue={initialValue?.name} disabled={busy} maxLength={120} name="name" required />
        {getFieldError(error, "name") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "name")}</span> : null}
      </label>
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Slug</span>
        <input autoCapitalize="none" autoCorrect="off" className={inputClassName} defaultValue={initialValue?.slug} disabled={busy} maxLength={200} name="slug" required spellCheck={false} />
        <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Use a stable value such as <span className="font-mono">annapurna-circuit</span>.</span>
        {getFieldError(error, "slug") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "slug")}</span> : null}
      </label>
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Description <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span></span>
        <textarea className={`${inputClassName} min-h-28 resize-y`} defaultValue={initialValue?.description ?? ""} disabled={busy} maxLength={10000} name="description" />
        {getFieldError(error, "description") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "description")}</span> : null}
      </label>
      {localError ? <InlineError message={localError} /> : null}
      {error ? <InlineError message={getErrorMessage(error, "Unable to save this route.")} /> : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5">
        <button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initialValue ? "Save Changes" : "Create Trail Route"}</button>
      </div>
    </form>
  );
}

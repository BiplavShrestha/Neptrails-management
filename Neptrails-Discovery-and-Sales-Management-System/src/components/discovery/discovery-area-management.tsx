"use client";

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
  flattenAreaTree,
  getValidParentCandidates,
  type AreaLocation,
  type DiscoveryAreaSummary,
  type DiscoveryAreaTreeNode,
} from "./area-tree";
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
import { getDiscoveryAreaChanges } from "./management-form-values";

const PAGE_SIZE = 20;

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type AreaListResponse = {
  areas: DiscoveryAreaSummary[];
  pagination: Pagination;
};

type AreaTreeResponse = {
  areas: DiscoveryAreaTreeNode[];
};

type AreaResponse = {
  area: DiscoveryAreaSummary;
};

type BackfillOverview = {
  eligibleCount: number;
  enabled: boolean;
  geocodingEnabled: boolean;
  run: null | { id: string; status: "RUNNING" | "PAUSED" | "COMPLETED" | "FAILED"; totalEligible: number; scannedCount: number; queuedCount: number; processedCount: number; failedCount: number; failureCode: string | null };
};

type AreaPayload = {
  name?: string;
  slug?: string;
  areaType?: string | null;
  description?: string | null;
  parentId?: string | null;
  location?: AreaLocation | null;
};

type DialogState =
  | { kind: "create" }
  | { kind: "edit" | "toggle"; area: DiscoveryAreaSummary }
  | { kind: "admin"; area: DiscoveryAreaSummary; action: "approve" | "correction_required" | "archive" | "restore" | "merge" | "link_identity" }
  | null;

type DiscoveryAreaManagementProps = {
  permissions: readonly string[];
  userId: string;
};

export function DiscoveryAreaManagement({
  permissions,
  userId,
}: DiscoveryAreaManagementProps) {
  const viewKey = `neptrails:view:${userId}:discovery-areas`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, { view: "list" as const, page: 1, searchDraft: "", search: "", status: "all", reviewFilter: "all", areaType: "", parentFilter: "all", sort: "name:asc" }, (value) => {
    const saved = viewFields(value);
    return { view: viewChoice(saved.view, ["list", "tree"], "list"), page: viewPage(saved.page), searchDraft: viewText(saved.searchDraft), search: viewText(saved.search), status: viewChoice(saved.status, ["all", "active", "inactive"], "all"), reviewFilter: viewChoice(saved.reviewFilter, ["all", "pending", "approved", "correction", "archived"], "all"), areaType: viewText(saved.areaType), parentFilter: viewText(saved.parentFilter, "all"), sort: viewChoice(saved.sort, ["name:asc", "name:desc", "areaType:asc", "createdAt:desc", "updatedAt:desc", "isActive:desc"], "name:asc") };
  }));
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const canCreate = permissionSet.has("AREA_CREATE");
  const canEdit = permissionSet.has("AREA_EDIT");
  const canDisable = permissionSet.has("AREA_DISABLE");
  const canAdmin = permissionSet.has("AREA_ADMIN");

  const [areas, setAreas] = useState<DiscoveryAreaSummary[]>([]);
  const [tree, setTree] = useState<DiscoveryAreaTreeNode[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [view, setView] = useState<"list" | "tree">(rememberedView.view);
  const [page, setPage] = useState(rememberedView.page);
  const [searchDraft, setSearchDraft] = useState(rememberedView.searchDraft);
  const [search, setSearch] = useState(rememberedView.search);
  const [status, setStatus] = useState<string>(rememberedView.status);
  const [reviewFilter, setReviewFilter] = useState<string>(rememberedView.reviewFilter);
  const [areaType, setAreaType] = useState(rememberedView.areaType);
  const [parentFilter, setParentFilter] = useState(rememberedView.parentFilter);
  const [sort, setSort] = useState<string>(rememberedView.sort);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isTreeLoading, setIsTreeLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<unknown>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [adminReason, setAdminReason] = useState("");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [osmType, setOsmType] = useState<"NODE" | "WAY" | "RELATION">("WAY");
  const [osmId, setOsmId] = useState("");
  const [osmContext, setOsmContext] = useState("");
  const [backfillOverview, setBackfillOverview] = useState<BackfillOverview | null>(null);
  const [backfillAction, setBackfillAction] = useState<"start" | "pause" | "resume" | null>(null);
  const [backfillConfirmation, setBackfillConfirmation] = useState("");
  const [backfillReason, setBackfillReason] = useState("");
  const [backfillError, setBackfillError] = useState<unknown>(null);
  const [backfillBusy, setBackfillBusy] = useState(false);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { view, page, searchDraft, search, status, reviewFilter, areaType, parentFilter, sort });
  }, [hydrated, viewKey, view, page, searchDraft, search, status, reviewFilter, areaType, parentFilter, sort]);
  useRememberedScroll(viewKey, hydrated && !isLoading && (view !== "tree" || !isTreeLoading));

  useEffect(() => {
    const controller = new AbortController();
    const [sortBy, sortOrder] = sort.split(":");
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      status,
      archived: reviewFilter === "archived" ? "true" : "false",
      sortBy,
      sortOrder,
    });
    if (search) query.set("search", search);
    if (areaType) query.set("areaType", areaType);
    if (parentFilter !== "all") query.set("parentId", parentFilter);
    if (reviewFilter === "pending") query.set("reviewStatus", "PENDING_REVIEW");
    if (reviewFilter === "approved") query.set("reviewStatus", "APPROVED");
    if (reviewFilter === "correction") query.set("reviewStatus", "CORRECTION_REQUIRED");

    async function loadAreas() {
      setIsLoading(true);
      setPageError(null);

      try {
        const body = await requestJson<AreaListResponse>(
          `/api/discovery-areas?${query.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (body.pagination.totalPages > 0 && page > body.pagination.totalPages) {
          setPage(body.pagination.totalPages);
          return;
        }
        setAreas(body.areas);
        setPagination(body.pagination);
      } catch (error) {
        if (!controller.signal.aborted) {
          setPageError(getErrorMessage(error, "Unable to load Discovery Areas."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadAreas();
    return () => controller.abort();
  }, [areaType, page, parentFilter, refreshKey, reviewFilter, search, sort, status]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTree() {
      setIsTreeLoading(true);
      setTreeError(null);
      try {
        const body = await requestJson<AreaTreeResponse>(
          "/api/discovery-areas/tree",
          { cache: "no-store", signal: controller.signal },
        );
        setTree(body.areas);
      } catch (error) {
        if (!controller.signal.aborted) {
          setTreeError(getErrorMessage(error, "Unable to load the Area hierarchy."));
        }
      } finally {
        if (!controller.signal.aborted) setIsTreeLoading(false);
      }
    }

    void loadTree();
    return () => controller.abort();
  }, [refreshKey]);

  const flatTree = useMemo(() => flattenAreaTree(tree), [tree]);
  useEffect(() => {
    if (!canAdmin) return;
    let active = true;
    const loadBackfill = async () => {
      try {
        const response = await requestJson<BackfillOverview>("/api/discovery-areas/backfill", { cache: "no-store" });
        if (active) setBackfillOverview(response);
      } catch (error) {
        if (active) setBackfillError(error);
      }
    };
    void loadBackfill();
    const timer = window.setInterval(() => void loadBackfill(), backfillOverview?.run?.status === "RUNNING" ? 5_000 : 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [backfillOverview?.run?.status, canAdmin, refreshKey]);
  const areaTypes = useMemo(
    () =>
      [...new Set(flatTree.map(({ area }) => area.areaType).filter(Boolean))]
        .sort((left, right) => left!.localeCompare(right!)) as string[],
    [flatTree],
  );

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
    setReviewFilter("all");
    setAreaType("");
    setParentFilter("all");
    setSort("name:asc");
    setPage(1);
  }

  function finishMutation(message: string) {
    setDialog(null);
    setDialogError(null);
    setNotice(message);
    setRefreshKey((value) => value + 1);
  }

  async function saveArea(payload: AreaPayload) {
    setIsMutating(true);
    setDialogError(null);
    setNotice(null);

    try {
      if (dialog?.kind === "edit") {
        await requestJson<AreaResponse>(
          `/api/discovery-areas/${encodeURIComponent(dialog.area.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        finishMutation(`Updated ${payload.name ?? dialog.area.name}.`);
      } else {
        await requestJson<AreaResponse>("/api/discovery-areas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        finishMutation(`Created ${payload.name}.`);
      }
    } catch (error) {
      setDialogError(error);
    } finally {
      setIsMutating(false);
    }
  }

  async function toggleArea(target: DiscoveryAreaSummary) {
    setIsMutating(true);
    setDialogError(null);
    setNotice(null);

    try {
      const action = target.isActive ? "disable" : "enable";
      await requestJson<AreaResponse>(
        `/api/discovery-areas/${encodeURIComponent(target.id)}/${action}`,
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

  function openEdit(area: DiscoveryAreaSummary) {
    setDialogError(null);
    setDialog({ kind: "edit", area });
  }

  function openToggle(area: DiscoveryAreaSummary) {
    setDialogError(null);
    setDialog({ kind: "toggle", area });
  }

  function openAdmin(area: DiscoveryAreaSummary, action: Extract<DialogState, { kind: "admin" }>["action"]) {
    setDialogError(null);
    setAdminReason("");
    setMergeTargetId("");
    setOsmType((area.osmType as "NODE" | "WAY" | "RELATION") ?? "WAY");
    setOsmId(area.osmId ?? "");
    setOsmContext(area.geographicContext ?? "");
    setDialog({ kind: "admin", area, action });
  }

  async function runAdminAction() {
    if (dialog?.kind !== "admin") return;
    setIsMutating(true);
    setDialogError(null);
    try {
      const { area, action } = dialog;
      let path = "";
      let body: Record<string, string> = {};
      if (action === "approve" || action === "correction_required") {
        path = `/api/discovery-areas/${encodeURIComponent(area.id)}/review`;
        body = { decision: action, reason: adminReason };
      } else if (action === "merge") {
        path = `/api/discovery-areas/${encodeURIComponent(area.id)}/merge`;
        body = { targetAreaId: mergeTargetId, reason: adminReason };
      } else if (action === "link_identity") {
        path = `/api/discovery-areas/${encodeURIComponent(area.id)}/osm-identity`;
        body = { osmType, osmId, geographicContext: osmContext, reason: adminReason };
      } else {
        path = `/api/discovery-areas/${encodeURIComponent(area.id)}/${action}`;
        body = { reason: adminReason };
      }
      const result = await requestJson(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const success = action === "approve" ? `Approved ${area.name}.`
        : action === "correction_required" ? `Flagged ${area.name} for correction.`
          : action === "merge" ? `Merged ${area.name}.`
            : action === "archive" ? `Archived ${area.name}.`
              : `Restored ${area.name}; existing Discovery assignments were preserved.`;
      void result;
      finishMutation(success);
    } catch (error) {
      setDialogError(error);
    } finally {
      setIsMutating(false);
    }
  }

  async function runBackfillAction() {
    if (!backfillAction || !backfillOverview) return;
    setBackfillBusy(true);
    setBackfillError(null);
    try {
      const body = backfillAction === "start"
        ? { action: "start", expectedCount: backfillOverview.eligibleCount, confirmation: backfillConfirmation }
        : { action: backfillAction, reason: backfillReason };
      await requestJson("/api/discovery-areas/backfill", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      setBackfillAction(null);
      setBackfillConfirmation(""); setBackfillReason("");
      const response = await requestJson<BackfillOverview>("/api/discovery-areas/backfill", { cache: "no-store" });
      setBackfillOverview(response);
      setNotice(backfillAction === "start" ? "One-time Area backfill started. The worker will apply global request limits." : backfillAction === "pause" ? "Area backfill paused." : "Area backfill resumed.");
    } catch (error) {
      setBackfillError(error);
    } finally {
      setBackfillBusy(false);
    }
  }

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Discovery Areas view…" />;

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
              Create Area
            </button>
          ) : null
        }
        description="Manage the searchable Area hierarchy and optional representative coordinates used by Discoveries."
        eyebrow="Discovery setup"
        title="Discovery Areas"
      />

      {notice ? (
        <p aria-live="polite" className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p>
      ) : null}
      {pageError ? <div className="mt-6"><InlineError message={pageError} /></div> : null}
      {canAdmin ? <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-labelledby="area-backfill-title">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold text-slate-950 dark:text-slate-100" id="area-backfill-title">Existing Discovery Area backfill</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">One-time, resumable, rate-limited processing. It never starts automatically.</p>
            {backfillOverview ? <p className="mt-2 text-sm text-slate-800 dark:text-slate-200">Eligible with coordinates: <strong>{backfillOverview.eligibleCount}</strong>{backfillOverview.run ? ` · ${formatBackfillStatus(backfillOverview.run.status)} · scanned ${backfillOverview.run.scannedCount}/${backfillOverview.run.totalEligible} · queued ${backfillOverview.run.queuedCount} · processed ${backfillOverview.run.processedCount} · failed ${backfillOverview.run.failedCount}` : " · not started"}</p> : null}
            {backfillOverview && (!backfillOverview.enabled || !backfillOverview.geocodingEnabled) ? <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">Set the backfill and Nominatim environment gates before starting. Public Nominatim also requires the separate policy confirmation gate.</p> : null}
            {backfillOverview?.run?.failureCode ? <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Paused reason: {backfillOverview.run.failureCode}</p> : null}
            {backfillError ? <p className="mt-2 text-sm text-rose-700 dark:text-rose-300">{getErrorMessage(backfillError, "Unable to load or update backfill state.")}</p> : null}
          </div>
          <div className="flex gap-2">
            {!backfillOverview?.run ? <button className={primaryButtonClassName} disabled={!backfillOverview?.eligibleCount || !backfillOverview.enabled || !backfillOverview.geocodingEnabled} onClick={() => { setBackfillAction("start"); setBackfillError(null); }} type="button">Review and start</button> : null}
            {backfillOverview?.run?.status === "RUNNING" ? <button className={secondaryButtonClassName} onClick={() => { setBackfillAction("pause"); setBackfillError(null); }} type="button">Pause</button> : null}
            {backfillOverview?.run?.status === "PAUSED" ? <button className={primaryButtonClassName} onClick={() => { setBackfillAction("resume"); setBackfillError(null); }} type="button">Resume</button> : null}
          </div>
        </div>
      </section> : null}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-1" role="group" aria-label="Area view">
          <button
            aria-pressed={view === "list"}
            className={`rounded-md px-3 py-2 text-sm font-semibold ${view === "list" ? "bg-slate-900 text-white" : "text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950"}`}
            onClick={() => setView("list")}
            type="button"
          >
            List
          </button>
          <button
            aria-pressed={view === "tree"}
            className={`rounded-md px-3 py-2 text-sm font-semibold ${view === "tree" ? "bg-slate-900 text-white" : "text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950"}`}
            onClick={() => setView("tree")}
            type="button"
          >
            Hierarchy
          </button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">Boundary editing is deferred to a later GIS task.</p>
      </div>

      {view === "list" ? (
        <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <form className="grid gap-4 border-b border-slate-200 dark:border-slate-800 p-4 md:grid-cols-2 xl:grid-cols-3" onSubmit={applySearch}>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Search Areas</span>
              <input className={inputClassName} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search by name" type="search" value={searchDraft} />
            </label>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Status</span>
              <select className={inputClassName} onChange={(event) => { setStatus(event.target.value); setPage(1); }} value={status}>
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Review</span>
              <select className={inputClassName} onChange={(event) => { setReviewFilter(event.target.value); setPage(1); }} value={reviewFilter}>
                <option value="all">All current Areas</option>
                <option value="pending">Pending review</option>
                <option value="approved">Approved</option>
                <option value="correction">Correction required</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Area type</span>
              <select className={inputClassName} onChange={(event) => { setAreaType(event.target.value); setPage(1); }} value={areaType}>
                <option value="">All Area types</option>
                {areaTypes.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Parent</span>
              <select className={inputClassName} onChange={(event) => { setParentFilter(event.target.value); setPage(1); }} value={parentFilter}>
                <option value="all">All parents</option>
                <option value="root">Root Areas only</option>
                {flatTree.map(({ area, depth }) => (
                  <option key={area.id} value={area.id}>{indentLabel(area.name, depth)}{area.isActive ? "" : " (inactive)"}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Sort</span>
              <select className={inputClassName} onChange={(event) => { setSort(event.target.value); setPage(1); }} value={sort}>
                <option value="name:asc">Name A–Z</option>
                <option value="name:desc">Name Z–A</option>
                <option value="areaType:asc">Area type A–Z</option>
                <option value="createdAt:desc">Newest first</option>
                <option value="updatedAt:desc">Recently updated</option>
                <option value="isActive:desc">Active first</option>
              </select>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <button className={primaryButtonClassName} type="submit">Search</button>
              <button className={secondaryButtonClassName} onClick={resetFilters} type="button">Reset</button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold" scope="col">Area</th>
                  <th className="px-4 py-3 font-semibold" scope="col">Type / Parent</th>
                  <th className="px-4 py-3 font-semibold" scope="col">Location</th>
                  <th className="px-4 py-3 font-semibold" scope="col">Status</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isLoading ? (
                  <tr><td className="px-4 py-10" colSpan={5}><LoadingSkeleton label="Loading Discovery Areas…" rows={3} /></td></tr>
                ) : areas.length === 0 ? (
                  <tr><td className="px-4 py-10 text-center text-slate-500 dark:text-slate-400" colSpan={5}>No Discovery Areas match the current filters.</td></tr>
                ) : areas.map((area) => (
                  <tr className="align-top" key={area.id}>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-slate-950 dark:text-slate-100">{area.name}</p>
                      <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">{area.slug}</p>
                      {area.nameNe ? <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{area.nameNe}</p> : null}
                      {area.geographicContext ? <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{area.geographicContext}</p> : null}
                      {area.description ? <p className="mt-2 max-w-md text-sm leading-5 text-slate-600 dark:text-slate-400">{area.description}</p> : null}
                    </td>
                    <td className="px-4 py-4 text-slate-700 dark:text-slate-300">
                      <p>{area.areaType || "No Area type"}</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Parent: {area.parent?.name ?? "Root"}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-slate-600 dark:text-slate-400">
                      {area.location ? <span>{formatCoordinate(area.location.latitude)}, {formatCoordinate(area.location.longitude)}</span> : "Not set"}
                      {area.hasBoundary ? <span className="mt-1 block text-xs font-medium text-emerald-700 dark:text-emerald-300">Boundary stored</span> : null}
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge isActive={area.isActive} />
                      <span className="mt-2 block text-xs font-medium text-slate-600 dark:text-slate-400">{formatReviewStatus(area.reviewStatus)}</span>
                      <span className="mt-2 block whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">Updated {formatDate(area.updatedAt)}</span>
                    </td>
                    <td className="px-4 py-4"><AreaActions area={area} canAdmin={canAdmin} canDisable={canDisable} canEdit={canEdit} onAdmin={openAdmin} onEdit={openEdit} onToggle={openToggle} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls disabled={isLoading} onPageChange={setPage} page={pagination.page} total={pagination.total} totalPages={pagination.totalPages} />
        </section>
      ) : (
        <section className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm sm:p-6" aria-labelledby="area-hierarchy-title">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100" id="area-hierarchy-title">Area hierarchy</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Root Areas and their descendants are shown in stable hierarchy order.</p>
          </div>
          {treeError ? <div className="mt-4"><InlineError message={treeError} /></div> : null}
          {isTreeLoading ? (
            <p role="status" className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Loading Area hierarchy…</p>
          ) : flatTree.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">No Discovery Areas have been created.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {flatTree.map(({ area, depth }) => (
                <li className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3" key={area.id} style={{ marginLeft: `${Math.min(depth, 8) * 1.25}rem` }}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span aria-hidden="true" className="text-slate-400">{depth > 0 ? "↳" : "●"}</span>
                        <p className="font-semibold text-slate-950 dark:text-slate-100">{area.name}</p>
                        <StatusBadge isActive={area.isActive} />
                      </div>
                      <p className="mt-1 pl-6 text-xs text-slate-500 dark:text-slate-400">{area.areaType || "No Area type"} · {area.slug}</p>
                    </div>
                    <AreaActions area={area} canAdmin={canAdmin} canDisable={canDisable} canEdit={canEdit} onAdmin={openAdmin} onEdit={openEdit} onToggle={openToggle} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {dialog?.kind === "create" || dialog?.kind === "edit" ? (
        <ManagementDialog
          busy={isMutating}
          description="Choose an active parent or leave the Area at the root. Representative coordinates are optional."
          onClose={closeDialog}
          title={dialog.kind === "create" ? "Create Discovery Area" : `Edit ${dialog.area.name}`}
        >
          <AreaForm
            busy={isMutating}
            error={dialogError}
            initialValue={dialog.kind === "edit" ? dialog.area : undefined}
            onCancel={closeDialog}
            onSubmit={saveArea}
            tree={tree}
          />
        </ManagementDialog>
      ) : null}

      {dialog?.kind === "toggle" ? (
        <ManagementDialog
          busy={isMutating}
          description={dialog.area.isActive ? "Deactivation preserves this Area, its children, and existing Discovery references. Descendants are not automatically deactivated." : "Activation makes this Area available for future assignment again."}
          onClose={closeDialog}
          title={`${dialog.area.isActive ? "Deactivate" : "Activate"} ${dialog.area.name}?`}
        >
          <div className="mt-6 space-y-5">
            {dialogError ? <InlineError message={getErrorMessage(dialogError, "Unable to update this Area.")} /> : null}
            <div className="flex flex-wrap justify-end gap-3">
              <button className={secondaryButtonClassName} disabled={isMutating} onClick={closeDialog} type="button">Cancel</button>
              <button className={dialog.area.isActive ? dangerButtonClassName : primaryButtonClassName} disabled={isMutating} onClick={() => void toggleArea(dialog.area)} type="button">
                {isMutating ? "Saving…" : dialog.area.isActive ? "Deactivate Area" : "Activate Area"}
              </button>
            </div>
          </div>
        </ManagementDialog>
      ) : null}
      {dialog?.kind === "admin" ? (
        <ManagementDialog
          busy={isMutating}
          description={adminActionDescription(dialog.action)}
          onClose={closeDialog}
          title={`${adminActionTitle(dialog.action)} ${dialog.area.name}`}
        >
          <div className="mt-5 space-y-4">
            {dialog.action === "merge" ? <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">Merge into
              <select className={inputClassName} disabled={isMutating} onChange={(event) => setMergeTargetId(event.target.value)} value={mergeTargetId}>
                <option value="">Choose a target Area</option>
                {flatTree.map(({ area }) => area.id !== dialog.area.id && area.isActive && !area.archivedAt ? <option key={area.id} value={area.id}>{area.name}{area.geographicContext ? ` · ${area.geographicContext}` : ""}</option> : null)}
              </select>
            </label> : null}
            {dialog.action === "link_identity" ? <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-800 dark:text-slate-200">OSM object type<select className={inputClassName} onChange={(event) => setOsmType(event.target.value as "NODE" | "WAY" | "RELATION")} value={osmType}><option value="NODE">Node</option><option value="WAY">Way</option><option value="RELATION">Relation</option></select></label><label className="text-sm font-medium text-slate-800 dark:text-slate-200">OSM object ID<input className={inputClassName} inputMode="numeric" onChange={(event) => setOsmId(event.target.value)} value={osmId} /></label><label className="text-sm font-medium text-slate-800 dark:text-slate-200 sm:col-span-2">Geographic context (optional)<input className={inputClassName} maxLength={500} onChange={(event) => setOsmContext(event.target.value)} value={osmContext} /></label></div> : null}
            {dialog.action !== "approve" ? <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">{dialog.action === "correction_required" ? "Correction reason" : "Reason"}
              <textarea className={inputClassName} disabled={isMutating} maxLength={2_000} onChange={(event) => setAdminReason(event.target.value)} rows={3} value={adminReason} />
            </label> : null}
            {dialogError ? <InlineError message={getErrorMessage(dialogError, "Unable to complete Area action.")} /> : null}
            <div className="flex justify-end gap-2"><button className={secondaryButtonClassName} disabled={isMutating} onClick={closeDialog} type="button">Cancel</button><button className={dialog.action === "archive" ? dangerButtonClassName : primaryButtonClassName} disabled={isMutating || (dialog.action !== "approve" && !adminReason.trim()) || (dialog.action === "merge" && !mergeTargetId) || (dialog.action === "link_identity" && !/^[1-9]\d{0,18}$/.test(osmId))} onClick={() => void runAdminAction()} type="button">{isMutating ? "Saving…" : adminActionTitle(dialog.action)}</button></div>
          </div>
        </ManagementDialog>
      ) : null}
      {backfillAction ? <ManagementDialog
        busy={backfillBusy}
        description={backfillAction === "start" ? "Review the current eligible count and confirm the one-time request explicitly. Each public-service request is globally paced to four per minute and no more than one per second." : "Record why the one-time backfill is being paused or resumed."}
        onClose={() => { if (!backfillBusy) { setBackfillAction(null); setBackfillError(null); } }}
        title={backfillAction === "start" ? "Start one-time Area backfill?" : `${backfillAction === "pause" ? "Pause" : "Resume"} Area backfill`}
      >
        <div className="mt-5 space-y-4">
          {backfillAction === "start" ? <><p className="text-sm text-slate-700 dark:text-slate-300">Current eligible count: <strong>{backfillOverview?.eligibleCount ?? 0}</strong>. No coordinates will be sent until the worker processes the queued requests.</p><label className="block text-sm font-medium text-slate-800 dark:text-slate-200">Type <code>START ONE-TIME AREA BACKFILL</code><input className={inputClassName} disabled={backfillBusy} onChange={(event) => setBackfillConfirmation(event.target.value)} value={backfillConfirmation} /></label></> : <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">Reason<textarea className={inputClassName} disabled={backfillBusy} maxLength={2_000} onChange={(event) => setBackfillReason(event.target.value)} rows={3} value={backfillReason} /></label>}
          {backfillError ? <InlineError message={getErrorMessage(backfillError, "Unable to update the one-time backfill.")} /> : null}
          <div className="flex justify-end gap-2"><button className={secondaryButtonClassName} disabled={backfillBusy} onClick={() => setBackfillAction(null)} type="button">Cancel</button><button className={primaryButtonClassName} disabled={backfillBusy || (backfillAction === "start" ? backfillConfirmation !== "START ONE-TIME AREA BACKFILL" : !backfillReason.trim())} onClick={() => void runBackfillAction()} type="button">{backfillBusy ? "Saving…" : backfillAction === "start" ? "Start one-time backfill" : backfillAction === "pause" ? "Pause backfill" : "Resume backfill"}</button></div>
        </div>
      </ManagementDialog> : null}
    </PageContainer>
  );
}

type AreaActionsProps = {
  area: DiscoveryAreaSummary;
  canAdmin: boolean;
  canDisable: boolean;
  canEdit: boolean;
  onAdmin: (area: DiscoveryAreaSummary, action: "approve" | "correction_required" | "archive" | "restore" | "merge" | "link_identity") => void;
  onEdit: (area: DiscoveryAreaSummary) => void;
  onToggle: (area: DiscoveryAreaSummary) => void;
};

function AreaActions({ area, canAdmin, canDisable, canEdit, onAdmin, onEdit, onToggle }: AreaActionsProps) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {canEdit ? <button className={secondaryButtonClassName} onClick={() => onEdit(area)} type="button">Edit</button> : null}
      {canDisable ? <button className={area.isActive ? dangerButtonClassName : secondaryButtonClassName} onClick={() => onToggle(area)} type="button">{area.isActive ? "Deactivate" : "Activate"}</button> : null}
      {canAdmin && !area.archivedAt && (area.reviewStatus === "PENDING_REVIEW" || area.reviewStatus === "CORRECTION_REQUIRED") ? <><button className={primaryButtonClassName} onClick={() => onAdmin(area, "approve")} type="button">Approve</button><button className={secondaryButtonClassName} onClick={() => onAdmin(area, "correction_required")} type="button">Needs correction</button></> : null}
      {canAdmin && !area.archivedAt ? <><button className={secondaryButtonClassName} onClick={() => onAdmin(area, "link_identity")} type="button">Link OSM ID</button><button className={secondaryButtonClassName} onClick={() => onAdmin(area, "merge")} type="button">Merge</button><button className={dangerButtonClassName} onClick={() => onAdmin(area, "archive")} type="button">Archive</button></> : null}
      {canAdmin && area.archivedAt && !area.mergedIntoId ? <button className={secondaryButtonClassName} onClick={() => onAdmin(area, "restore")} type="button">Restore</button> : null}
      {!canEdit && !canDisable && !canAdmin ? <span className="text-slate-400">—</span> : null}
    </div>
  );
}

function formatReviewStatus(status: string | undefined): string {
  switch (status) {
    case "PENDING_REVIEW": return "Pending review";
    case "CORRECTION_REQUIRED": return "Correction required";
    case "ARCHIVED": return "Archived";
    case "APPROVED": return "Approved";
    default: return "Legacy Area";
  }
}

function formatBackfillStatus(status: BackfillOverview["run"] extends infer R ? R extends { status: infer S } ? S : never : never): string {
  switch (status) {
    case "RUNNING": return "Running";
    case "PAUSED": return "Paused";
    case "COMPLETED": return "Completed";
    case "FAILED": return "Failed";
  }
}

function adminActionTitle(action: Extract<DialogState, { kind: "admin" }>["action"]): string {
  switch (action) {
    case "approve": return "Approve";
    case "correction_required": return "Flag for correction";
    case "archive": return "Archive";
    case "restore": return "Restore";
    case "merge": return "Merge Area";
    case "link_identity": return "Link OSM identity";
  }
}

function adminActionDescription(action: Extract<DialogState, { kind: "admin" }>["action"]): string {
  switch (action) {
    case "approve": return "Approve this Area for the shared searchable catalogue.";
    case "correction_required": return "Record why this manual Area needs correction. It remains available while the correction is handled.";
    case "archive": return "Archived Areas are excluded from selection. Existing Discovery references stay visible and are flagged for reassignment.";
    case "restore": return "Restore this Area to the catalogue. Existing Discovery assignments will not be reversed.";
    case "merge": return "Transfer Discovery references and children to the target Area, then archive this Area with its identity and audit history preserved.";
    case "link_identity": return "Link this Area to an exact OSM object identity. Duplicate confirmed identities are blocked.";
  }
}

type AreaFormProps = {
  busy: boolean;
  error: unknown;
  initialValue?: DiscoveryAreaSummary;
  onCancel: () => void;
  onSubmit: (payload: AreaPayload) => Promise<void>;
  tree: readonly DiscoveryAreaTreeNode[];
};

function AreaForm({ busy, error, initialValue, onCancel, onSubmit, tree }: AreaFormProps) {
  const [hasLocation, setHasLocation] = useState(Boolean(initialValue?.location));
  const [latitude, setLatitude] = useState(initialValue?.location ? String(initialValue.location.latitude) : "");
  const [longitude, setLongitude] = useState(initialValue?.location ? String(initialValue.location.longitude) : "");
  const [localError, setLocalError] = useState<string | null>(null);
  const candidates = useMemo(() => getValidParentCandidates(tree, initialValue?.id), [initialValue?.id, tree]);
  const currentParentIsUnavailable = Boolean(
    initialValue?.parentId && !candidates.some(({ area }) => area.id === initialValue.parentId),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") ?? "").trim(),
      slug: String(form.get("slug") ?? "").trim(),
      areaType: String(form.get("areaType") ?? "").trim() || null,
      description: String(form.get("description") ?? "").trim() || null,
      parentId: String(form.get("parentId") ?? "").trim() || null,
      location: null as AreaLocation | null,
    };

    if (hasLocation) {
      const parsedLatitude = Number(latitude);
      const parsedLongitude = Number(longitude);
      if (latitude.trim() === "" || longitude.trim() === "" || !Number.isFinite(parsedLatitude) || !Number.isFinite(parsedLongitude)) {
        setLocalError("Enter both Latitude and Longitude as valid numbers.");
        return;
      }
      if (parsedLatitude < -90 || parsedLatitude > 90) {
        setLocalError("Latitude must be between -90 and 90.");
        return;
      }
      if (parsedLongitude < -180 || parsedLongitude > 180) {
        setLocalError("Longitude must be between -180 and 180.");
        return;
      }
      values.location = { latitude: parsedLatitude, longitude: parsedLongitude };
    }

    if (!initialValue) {
      void onSubmit(values);
      return;
    }

    const changes = getDiscoveryAreaChanges(initialValue, values);

    if (Object.keys(changes).length === 0) {
      setLocalError("Make at least one change before saving.");
      return;
    }

    void onSubmit(changes);
  }

  return (
    <form className="mt-6 space-y-5" onSubmit={submit}>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Name</span>
          <input autoFocus className={inputClassName} defaultValue={initialValue?.name} disabled={busy} maxLength={200} name="name" required />
          {getFieldError(error, "name") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "name")}</span> : null}
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Slug</span>
          <input autoCapitalize="none" autoCorrect="off" className={inputClassName} defaultValue={initialValue?.slug} disabled={busy} maxLength={400} name="slug" required spellCheck={false} />
          {getFieldError(error, "slug") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "slug")}</span> : null}
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Area type <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span></span>
          <input className={inputClassName} defaultValue={initialValue?.areaType ?? ""} disabled={busy} list="known-area-types" maxLength={100} name="areaType" placeholder="Province, District, City…" />
          <datalist id="known-area-types">{[...new Set(flattenAreaTree(tree).map(({ area }) => area.areaType).filter(Boolean))].map((value) => <option key={value!} value={value!} />)}</datalist>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Parent Area <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span></span>
          <select className={inputClassName} defaultValue={initialValue?.parentId ?? ""} disabled={busy} name="parentId">
            <option value="">No parent (root Area)</option>
            {currentParentIsUnavailable && initialValue?.parent ? <option value={initialValue.parent.id}>{initialValue.parent.name} (current, inactive or unavailable)</option> : null}
            {candidates.map(({ area, depth }) => <option key={area.id} value={area.id}>{indentLabel(area.name, depth)}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">The current Area, its descendants, and inactive candidates are excluded.</span>
          {getFieldError(error, "parentId") ? <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{getFieldError(error, "parentId")}</span> : null}
        </label>
      </div>
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Description <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span></span>
        <textarea className={`${inputClassName} min-h-24 resize-y`} defaultValue={initialValue?.description ?? ""} disabled={busy} maxLength={10000} name="description" />
      </label>

      <fieldset className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Representative point</legend>
        <label className="flex items-start gap-3">
          <input checked={hasLocation} className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-700 dark:text-emerald-300 focus:ring-emerald-600" disabled={busy} onChange={(event) => setHasLocation(event.target.checked)} type="checkbox" />
          <span><span className="block text-sm font-medium text-slate-800 dark:text-slate-200">Store latitude and longitude</span><span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">This is a representative point only. No map provider is used.</span></span>
        </label>
        {hasLocation ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Latitude</span><input className={inputClassName} disabled={busy} max="90" min="-90" onChange={(event) => setLatitude(event.target.value)} placeholder="27.7172" required step="any" type="number" value={latitude} /></label>
            <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Longitude</span><input className={inputClassName} disabled={busy} max="180" min="-180" onChange={(event) => setLongitude(event.target.value)} placeholder="85.3240" required step="any" type="number" value={longitude} /></label>
          </div>
        ) : null}
        {initialValue?.hasBoundary ? <p className="mt-4 rounded-lg bg-emerald-50 dark:bg-emerald-950 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">This Area has a stored boundary. This form does not modify it.</p> : null}
      </fieldset>

      {localError ? <InlineError message={localError} /> : null}
      {error ? <InlineError message={getErrorMessage(error, "Unable to save this Area.")} /> : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5">
        <button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initialValue ? "Save Changes" : "Create Area"}</button>
      </div>
    </form>
  );
}

function indentLabel(label: string, depth: number): string {
  return `${"— ".repeat(Math.min(depth, 6))}${label}`;
}

function formatCoordinate(value: number): string {
  return Number.isFinite(value) ? value.toFixed(5).replace(/\.?0+$/, "") : "Unknown";
}

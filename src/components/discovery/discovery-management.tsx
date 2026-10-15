"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { DISCOVERY_FIELD_LABELS, ONBOARDING_LEVELS, onboardingLabel } from "@/lib/discovery-fields";
import { TRAIL_ROUTE_LABEL } from "@/lib/trail-routes";

import { DiscoveryForm } from "./discovery-form";
import {
  DISCOVERY_STATUSES,
  formatDiscoveryStatus,
  type DiscoveryMutationPayload,
  type DiscoveryOptions,
  type DiscoveryRelationOption,
  type DiscoveryStatusValue,
} from "./discovery-record";
import {
  formatDate,
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  PaginationControls,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
} from "./management-shared";

const PAGE_SIZE = 20;

type DiscoverySummary = {
  id: string;
  fid: number;
  onboardingLikelihood: number | null;
  primaryPhone: string | null;
  phoneContactCount: number;
  finalpointFid: string | null;
  name: string | null;
  propertyName: string | null;
  ownerContactName: string | null;
  type: DiscoveryRelationOption | null;
  area: DiscoveryRelationOption | null;
  trailRoutes: string[];
  phone: string | null;
  address: string | null;
  status: DiscoveryStatusValue;
  hasLocation: boolean;
  images: Record<string, { present: boolean; count: number | null }>;
  createdAt: string;
  updatedAt: string;
};

type ListResponse = {
  discoveries: DiscoverySummary[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type DiscoveryManagementProps = { permissions: readonly string[]; initialTrailRouteId?: string };

export function DiscoveryManagement({ permissions, initialTrailRouteId = "" }: DiscoveryManagementProps) {
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const canCreate = permissionSet.has("DISCOVERY_CREATE");
  const canEdit = permissionSet.has("DISCOVERY_EDIT");
  const [discoveries, setDiscoveries] = useState<DiscoverySummary[]>([]);
  const [options, setOptions] = useState<DiscoveryOptions>({ types: [], areas: [] });
  const [pagination, setPagination] = useState({ page: 1, pageSize: PAGE_SIZE, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState("auto");
  const [onboardingFilter, setOnboardingFilter] = useState("");
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);
  const [typeId, setTypeId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [trailRouteId, setTrailRouteId] = useState(initialTrailRouteId);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("updatedAt:desc");
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);
  const [isMutating, setIsMutating] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void requestJson<DiscoveryOptions>("/api/discoveries/options", {
      cache: "no-store",
      signal: controller.signal,
    }).then(setOptions).catch((error) => {
      if (!controller.signal.aborted) setPageError(getErrorMessage(error, "Unable to load Type and Area options."));
    });
    return () => controller.abort();
  }, [refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const [sortBy, sortOrder] = sort.split(":");
    const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sortBy, sortOrder });
    if (search) query.set("search", search);
    query.set("searchMode", searchMode);
    if (onboardingFilter) query.set("onboardingLikelihood", onboardingFilter);
    if (typeId) query.set("typeId", typeId);
    if (areaId) query.set("areaId", areaId);
    if (trailRouteId) query.set("trailRouteId", trailRouteId);
    if (status) query.set("status", status);
    async function loadDiscoveries() {
      setIsLoading(true);
      setPageError(null);
      try {
        const body = await requestJson<ListResponse>(`/api/discoveries?${query}`, { cache: "no-store", signal: controller.signal });
        if (body.pagination.totalPages > 0 && page > body.pagination.totalPages) {
          setPage(body.pagination.totalPages);
          return;
        }
        setDiscoveries(body.discoveries);
        setPagination(body.pagination);
      } catch (error) {
        if (!controller.signal.aborted) setPageError(getErrorMessage(error, "Unable to load Discoveries."));
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadDiscoveries();
    return () => controller.abort();
  }, [areaId, trailRouteId, page, refreshKey, search, searchMode, onboardingFilter, sort, status, typeId]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function resetFilters() {
    setSearchMode("auto"); setOnboardingFilter("");
    setSearchDraft(""); setSearch(""); setTypeId(""); setAreaId(""); setTrailRouteId(""); setStatus(""); setSort("updatedAt:desc"); setPage(1);
  }

  async function create(payload: DiscoveryMutationPayload) {
    setIsMutating(true); setMutationError(null); setNotice(null);
    try {
      const body = await requestJson<{ discovery: { id: string; propertyName: string | null; name: string | null } }>("/api/discoveries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setCreating(false);
      setNotice(`Created ${body.discovery.propertyName ?? body.discovery.name ?? "Discovery"}.`);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setMutationError(error);
      throw error;
    } finally { setIsMutating(false); }
  }

  async function setLikelihood(discovery: DiscoverySummary, value: string) {
    setRatingBusy(discovery.id); setPageError(null); setNotice(null);
    try {
      const likelihood = value ? Number(value) : null;
      await requestJson(`/api/discoveries/${discovery.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingLikelihood: likelihood }),
      });
      setNotice(`FID ${discovery.fid}: onboarding likelihood saved as ${onboardingLabel(likelihood)}.`);
      setRefreshKey((value) => value + 1);
    } catch (error) { setPageError(getErrorMessage(error, "Unable to save onboarding likelihood.")); }
    finally { setRatingBusy(null); }
  }

  const activeFilters = Boolean(search || typeId || areaId || trailRouteId || status || onboardingFilter || searchMode !== "auto" || sort !== "updatedAt:desc");

  return (
    <PageContainer>
      <PageHeader
        actions={canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setCreating(true); }} type="button">Create Discovery</button> : null}
        description="Search and maintain discovered tourism properties and businesses. Status and ownership changes use their dedicated workflows."
        eyebrow="Discovery"
        title="Discoveries"
      />
      {notice ? <p aria-live="polite" className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p> : null}
      {pageError ? <div className="mt-6"><InlineError message={pageError} /></div> : null}
      <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <form className="grid gap-4 border-b border-slate-200 dark:border-slate-800 p-4 md:grid-cols-2 xl:grid-cols-6 xl:items-end" onSubmit={applySearch}>
          <label className="xl:col-span-2"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Search</span><input className={inputClassName} onChange={(event) => setSearchDraft(event.target.value)} placeholder={searchMode === "phone" ? "Phone number" : `FID or ${DISCOVERY_FIELD_LABELS.propertyName}`} type="search" value={searchDraft} /><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Numbers match an exact FID. Select Phone for phone searches. Text also searches {DISCOVERY_FIELD_LABELS.name} and {DISCOVERY_FIELD_LABELS.ownerContactName}.</span></label>
          <FilterSelect label="Search in" value={searchMode} onChange={(value) => { setSearchMode(value); setPage(1); }}><option value="auto">FID or text</option><option value="fid">FID (exact)</option><option value="phone">Phone</option><option value="text">All text fields</option><option value="sourceFid">Source FID (exact)</option></FilterSelect>
          <FilterSelect label="Onboarding likelihood" value={onboardingFilter} onChange={(value) => { setOnboardingFilter(value); setPage(1); }}><option value="">All levels</option>{ONBOARDING_LEVELS.map(({ value, label }) => <option key={value} value={value}>{value}/5 · {label}</option>)}</FilterSelect>
          <FilterSelect label="Type" value={typeId} onChange={(value) => { setTypeId(value); setPage(1); }}><option value="">All Types</option>{options.types.map((type) => <option key={type.id} value={type.id}>{type.name}{type.isActive ? "" : " (inactive)"}</option>)}</FilterSelect>
          <FilterSelect label="Area" value={areaId} onChange={(value) => { setAreaId(value); setPage(1); }}><option value="">All Areas</option>{options.areas.map((area) => <option key={area.id} value={area.id}>{area.name}{area.isActive ? "" : " (inactive)"}</option>)}</FilterSelect>
          <FilterSelect label="Trail Route" value={trailRouteId} onChange={(value) => { setTrailRouteId(value); setPage(1); }}><option value="">All Trail Routes</option>{(options.trailRoutes ?? []).map((route) => <option key={route.id} value={route.id}>{route.name}{route.isActive ? "" : " (inactive)"}</option>)}</FilterSelect>
          <FilterSelect label="Status" value={status} onChange={(value) => { setStatus(value); setPage(1); }}><option value="">All statuses</option>{DISCOVERY_STATUSES.map((value) => <option key={value} value={value}>{formatDiscoveryStatus(value)}</option>)}</FilterSelect>
          <FilterSelect label="Sort" value={sort} onChange={(value) => { setSort(value); setPage(1); }}>
            <option value="updatedAt:desc">Recently updated</option><option value="createdAt:desc">Recently created</option><option value="propertyName:asc">{DISCOVERY_FIELD_LABELS.propertyName} A–Z</option><option value="name:asc">{DISCOVERY_FIELD_LABELS.name} A–Z</option><option value="status:asc">Status A–Z</option>
            <option value="fid:asc">FID ascending</option><option value="fid:desc">FID descending</option><option value="onboardingLikelihood:desc">Highest onboarding likelihood</option>
          </FilterSelect>
          <div className="flex gap-2 xl:col-span-6"><button className={primaryButtonClassName} type="submit">Apply search</button><button className={secondaryButtonClassName} disabled={!activeFilters && !searchDraft} onClick={resetFilters} type="button">Reset</button></div>
        </form>
        {isLoading ? <p className="p-8 text-center text-sm text-slate-600 dark:text-slate-400">Loading Discoveries…</p> : discoveries.length === 0 ? (
          <div className="px-6 py-14 text-center"><h2 className="text-xl font-semibold text-slate-950 dark:text-slate-100">No discoveries yet.</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Create the first Discovery or adjust the current filters.</p>{canCreate ? <button className={`${primaryButtonClassName} mt-5`} onClick={() => setCreating(true)} type="button">Create Discovery</button> : null}</div>
        ) : (
          <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-950 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400"><tr><th className="px-4 py-3">FID</th><th className="px-4 py-3">{DISCOVERY_FIELD_LABELS.propertyName}</th><th className="px-4 py-3">{DISCOVERY_FIELD_LABELS.name}</th><th className="px-4 py-3">{DISCOVERY_FIELD_LABELS.ownerContactName}</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Area</th><th className="px-4 py-3">{TRAIL_ROUTE_LABEL}</th><th className="px-4 py-3">Primary phone</th><th className="px-4 py-3">Call info</th><th className="px-4 py-3">Onboarding likelihood</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {discoveries.map((discovery) => <tr key={discovery.id} className="align-top">
              <td className="px-4 py-4 font-mono font-semibold text-slate-900 dark:text-slate-100">{discovery.fid}</td>
              <td className="px-4 py-4 font-medium text-slate-950 dark:text-slate-100">{discovery.propertyName ?? "—"}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.name ?? "—"}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.ownerContactName ?? "—"}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.type?.name ?? "—"}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.area?.name ?? "—"}</td>
              <td className="min-w-40 max-w-xs px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.trailRoutes?.length ? <ul className="space-y-1">{discovery.trailRoutes.map((route) => <li key={route} className="break-words">{route}</li>)}</ul> : <span className="text-slate-500 dark:text-slate-400">Not assigned</span>}</td>
              <td className="px-4 py-4 text-slate-700 dark:text-slate-300">{discovery.primaryPhone ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-4"><Link aria-label={`Call info for FID ${discovery.fid}`} className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200" href={`/app/discoveries/${discovery.id}/call-info`}>Open</Link></td>
              <td className="min-w-48 px-4 py-4">{canEdit ? <select aria-label={`Onboarding likelihood for FID ${discovery.fid}`} className={`${inputClassName} mt-0`} disabled={ratingBusy !== null} value={discovery.onboardingLikelihood ?? ""} onChange={(event) => void setLikelihood(discovery, event.target.value)}><option value="">Not assessed</option>{ONBOARDING_LEVELS.map(({ value, label }) => <option key={value} value={value}>{value}/5 · {label}</option>)}</select> : onboardingLabel(discovery.onboardingLikelihood)}</td>
              <td className="px-4 py-4"><span className="inline-flex rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">{formatDiscoveryStatus(discovery.status)}</span></td><td className="px-4 py-4 text-slate-600 dark:text-slate-400">{formatDate(discovery.updatedAt)}</td><td className="px-4 py-4"><div className="flex gap-3"><Link className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200" href={`/app/discoveries/${discovery.id}`}>Open</Link>{canEdit ? <Link className="font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-slate-100" href={`/app/discoveries/${discovery.id}?edit=1`}>Edit</Link> : null}</div></td></tr>)}
          </tbody></table></div>
        )}
        <PaginationControls disabled={isLoading} onPageChange={setPage} page={pagination.page} total={pagination.total} totalPages={pagination.totalPages} />
      </section>
      {creating ? <ManagementDialog busy={isMutating} description="Status defaults to Discovered. Owner information is managed through a later ownership workflow." onClose={() => { if (!isMutating) setCreating(false); }} title="Create Discovery"><DiscoveryForm busy={isMutating} error={mutationError} onCancel={() => setCreating(false)} onSave={create} options={options} /></ManagementDialog> : null}
    </PageContainer>
  );
}

function FilterSelect({ children, label, value, onChange }: { children: React.ReactNode; label: string; value: string; onChange: (value: string) => void }) {
  return <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span><select className={inputClassName} onChange={(event) => { onChange(event.target.value); }} value={value}>{children}</select></label>;
}

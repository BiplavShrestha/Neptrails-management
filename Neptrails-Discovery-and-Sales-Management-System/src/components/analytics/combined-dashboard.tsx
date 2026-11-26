"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { LoadingSkeleton, PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { readViewState, useHydrated, useRememberedScroll, viewDate, writeViewState } from "@/lib/view-state";
import type { DashboardData } from "@/server/analytics/analytics-types";

import { AnalyticsSection, EmptyState, MetricCard } from "./analytics-visuals";
import { RecentDiscoveries } from "./recent-discoveries";

type Overview = Pick<DashboardData, "discoverySummary" | "contactSummary"> & { taskSummary: null | { pending: number; overdue: number } };
type ChartItem = { key: string; label: string; count: number; href?: string };
type Contact = { totalLogs: number; uniqueDiscoveries: number; period: { label: string; fromDate: string; toDate: string; bucketSize: "day" | "week" | "month" }; buckets: ChartItem[] };
type StaffRow = { key: string; name: string; contactLogs: number | null; pendingTasks: number | null; claimsReviewed: number | null; verifications: number | null };
type SectionState<T> = { data: T | null; loading: boolean; error: string | null; retry: () => void };

type DashboardView = { preset: string; from: string; to: string; applied: string };
const defaultDashboardView: DashboardView = { preset: "thisMonth", from: "", to: "", applied: "&preset=thisMonth" };

function parseDashboardView(value: unknown): DashboardView {
  if (!value || typeof value !== "object") return defaultDashboardView;
  const saved = value as Record<string, unknown>;
  const presets = ["thisMonth", "last7", "last30", "custom"];
  const preset = typeof saved.preset === "string" && presets.includes(saved.preset) ? saved.preset : "thisMonth";
  const from = viewDate(saved.from);
  const to = viewDate(saved.to);
  const appliedParams = new URLSearchParams(typeof saved.applied === "string" ? saved.applied.replace(/^&/, "") : "");
  const appliedPreset = appliedParams.get("preset");
  const appliedFrom = viewDate(appliedParams.get("from"));
  const appliedTo = viewDate(appliedParams.get("to"));
  const customDays = (Date.parse(`${appliedTo}T00:00:00Z`) - Date.parse(`${appliedFrom}T00:00:00Z`)) / 86_400_000 + 1;
  const applied = appliedPreset === "custom" && appliedFrom && appliedTo && appliedFrom <= appliedTo && customDays <= 366
    ? `&preset=custom&from=${appliedFrom}&to=${appliedTo}`
    : appliedPreset && presets.includes(appliedPreset) && appliedPreset !== "custom" ? `&preset=${appliedPreset}` : defaultDashboardView.applied;
  return { preset, from, to, applied };
}

function useSection<T>(section: string, query = "", enabled = true): SectionState<T> {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: T | null; error: string | null } | null>(null);
  const key = `${section}:${query}:${revision}`;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(`/api/dashboard/combined?section=${section}${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load this section (${response.status}).`);
        return response.json() as Promise<{ data: T | null }>;
      })
      .then((response) => { if (!controller.signal.aborted) setResult({ key, data: response.data, error: null }); })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key, data: null, error: failure instanceof Error ? failure.message : "Could not load this section." });
      });
    return () => controller.abort();
  }, [section, query, key, enabled]);
  return { data: enabled && result?.key === key ? result.data : null,
    loading: enabled && result?.key !== key,
    error: enabled && result?.key === key ? result.error : null,
    retry: () => setRevision((current) => current + 1) };
}

function SectionBody<T>({ state, children, emptyMessage }: { state: SectionState<T>; children: (data: T) => React.ReactNode; emptyMessage: string }) {
  if (state.loading) return <LoadingSkeleton label="Loading dashboard section…" rows={3} />;
  if (state.error) return <div role="alert" className="rounded-xl border border-rose-200 p-4 text-sm text-rose-800 dark:border-rose-900 dark:text-rose-300"><p>{state.error}</p><button className="mt-3 rounded-lg border border-current px-3 py-1.5 font-semibold" onClick={state.retry} type="button">Retry this section</button></div>;
  if (state.data === null) return <EmptyState message={emptyMessage} />;
  return children(state.data);
}

function InteractiveChart({ items, emptyMessage }: { items: ChartItem[]; emptyMessage: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const maximum = Math.max(1, ...items.map((item) => item.count));
  if (!items.length || items.every((item) => item.count === 0)) return <EmptyState message={emptyMessage} />;
  const active = items.find((item) => item.key === selected);
  return <div><ul className="space-y-3" aria-label="Interactive chart">{items.map((item) => <li key={item.key}><button aria-pressed={selected === item.key} className="w-full rounded-lg p-2 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:hover:bg-slate-800" onClick={() => setSelected(item.key)} type="button"><span className="flex justify-between gap-3 text-sm"><span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span><span className="tabular-nums text-slate-600 dark:text-slate-400">{item.count.toLocaleString()}</span></span><span className="mt-2 block h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><span className="block h-full rounded-full bg-emerald-600" style={{ width: `${(item.count / maximum) * 100}%` }} /></span></button></li>)}</ul>{active ? <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100"><strong>{active.label}: {active.count.toLocaleString()}</strong>{active.href ? <Link className="ml-3 underline" href={active.href}>View records →</Link> : null}</div> : null}</div>;
}

function summaryCards(data: Overview): Array<{ key: string; label: string; value: number; description: string; href?: string }> {
  const cards: Array<{ key: string; label: string; value: number; description: string; href?: string }> = [];
  if (data.discoverySummary) {
    const d = data.discoverySummary;
    cards.push(
      { key: "active", label: "Active Discoveries", value: d.activeDiscoveries, description: "Current four-state workflow records.", href: "/app/dashboard/active" },
      { key: "discovery", label: "Discovery", value: d.discovery, description: "Current initial state.", href: "/app/dashboard/discovery" },
      { key: "verificationContact", label: "Verification & Contact", value: d.verificationContact, description: "Current Phase 1 records.", href: "/app/dashboard/verificationContact" },
      { key: "ownershipClaim", label: "Ownership Claim", value: d.ownershipClaim, description: "Current Phase 2 records.", href: "/app/dashboard/ownershipClaim" },
      { key: "makingBookable", label: "Making Bookable", value: d.makingBookable, description: "Current Phase 3 records.", href: "/app/dashboard/makingBookable" },
      { key: "rejected", label: "Rejected", value: d.rejected, description: "Excluded from active totals. Open to see each record’s phase before rejection.", href: "/app/dashboard/rejected" },
    );
    if (d.everContacted !== null) cards.push({ key: "contacted", label: "Ever Contacted", value: d.everContacted, description: "Active Discoveries with any Contact Log.", href: "/app/dashboard/contacted" });
  }
  if (data.taskSummary) cards.push(
    { key: "pendingTasks", label: "Pending Tasks", value: data.taskSummary.pending, description: "Current pending Tasks.", href: "/app/dashboard/pendingTasks" },
    { key: "overdueTasks", label: "Overdue Tasks", value: data.taskSummary.overdue, description: "Pending Tasks past their due time.", href: "/app/dashboard/overdueTasks" },
  );
  if (data.contactSummary) cards.push(
    { key: "noAnswerAttempts", label: "No Answer Attempts", value: data.contactSummary.noAnswerAttempts, description: "Latest Contact Log per active Discovery.", href: "/app/dashboard/noAnswerAttempts" },
    { key: "wrongNumberAttempts", label: "Wrong Number Attempts", value: data.contactSummary.wrongNumberAttempts, description: "Latest Contact Log per active Discovery.", href: "/app/dashboard/wrongNumberAttempts" },
  );
  return cards;
}

function DashboardMetrics({ cards }: { cards: ReturnType<typeof summaryCards> }) {
  const preferredKeys = ["active", "pendingTasks", "overdueTasks", "contacted"];
  const featured = preferredKeys.flatMap((key) => {
    const card = cards.find((item) => item.key === key);
    return card ? [card] : [];
  });

  for (const card of cards) {
    if (featured.length >= 4) break;
    if (!featured.some((item) => item.key === card.key)) featured.push(card);
  }

  const featuredKeys = new Set(featured.map((item) => item.key));
  const remaining = cards.filter((item) => !featuredKeys.has(item.key));

  return (
    <>
      <div className="app-metric-grid">
        {featured.map(({ key, ...card }) => <MetricCard key={key} {...card} />)}
      </div>
      {remaining.length ? (
        <details className="app-extra-metrics mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-200">
            More operational metrics ({remaining.length})
          </summary>
          <div className="app-metric-grid mt-4">
            {remaining.map(({ key, ...card }) => <MetricCard key={key} {...card} />)}
          </div>
        </details>
      ) : null}
    </>
  );
}

function contactHref(period: Contact["period"], bucket?: ChartItem) {
  let fromDate = period.fromDate;
  let toDate = period.toDate;
  if (bucket) {
    const start = bucket.key.length === 7 ? `${bucket.key}-01` : bucket.key;
    let end = start;
    if (period.bucketSize === "week") end = new Date(new Date(`${start}T00:00:00Z`).getTime() + 6 * 86_400_000).toISOString().slice(0, 10);
    if (period.bucketSize === "month") end = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).toISOString().slice(0, 10);
    fromDate = start > fromDate ? start : fromDate;
    toDate = end < toDate ? end : toDate;
  }
  return `/app/dashboard/contact-activity?from=${fromDate}&to=${toDate}`;
}

export function CombinedDashboard({ canViewStaff, canViewMigration, canViewDiscoveries, userId }: { canViewStaff: boolean; canViewMigration: boolean; canViewDiscoveries: boolean; userId: string }) {
  const viewKey = `neptrails:view:${userId}:dashboard`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, defaultDashboardView, parseDashboardView));
  const [preset, setPreset] = useState(rememberedView.preset);
  const [from, setFrom] = useState(rememberedView.from);
  const [to, setTo] = useState(rememberedView.to);
  const [periodError, setPeriodError] = useState<string | null>(null);
  const [applied, setApplied] = useState(rememberedView.applied);
  const overview = useSection<Overview>("overview");
  const phase = useSection<ChartItem[]>("phase");
  const contact = useSection<Contact>("contact", applied);
  const tasks = useSection<ChartItem[]>("tasks");
  const staff = useSection<StaffRow[]>("staff", applied, canViewStaff);
  const migration = useSection<ChartItem[]>("migration", "", canViewMigration);
  const exportQuery = applied.replace(/^&/, "");

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { preset, from, to, applied } satisfies DashboardView);
  }, [hydrated, viewKey, preset, from, to, applied]);
  useRememberedScroll(viewKey, hydrated && !overview.loading && !phase.loading && !contact.loading && !tasks.loading && !staff.loading && !migration.loading);

  function applyPeriod() {
    if (preset === "custom") {
      const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
      if (!from || !to || from > to || !Number.isFinite(days) || days > 366) {
        setPeriodError("Choose a valid custom period of at most 366 days.");
        return;
      }
    }
    setPeriodError(null);
    setApplied(`&preset=${preset}${preset === "custom" ? `&from=${from}&to=${to}` : ""}`);
  }

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Dashboard view…" />;

  return <PageContainer>
    <PageHeader eyebrow="Workspace" title="Operations Dashboard" description="Current discovery work, pending tasks, and contact activity." actions={<div className="flex flex-wrap gap-2"><a className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" href={`/api/dashboard/export?format=csv&${exportQuery}`}>Export CSV</a><a className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" href={`/api/dashboard/export?format=pdf&${exportQuery}`}>Export PDF</a></div>} />
    <section className="mt-6" aria-label="Operations overview">
      <SectionBody state={overview} emptyMessage="No dashboard metrics are available for your permissions.">
        {(data) => {
          const cards = summaryCards(data);
          return cards.length ? <DashboardMetrics cards={cards} /> : <EmptyState message="No dashboard metrics are available for your permissions." />;
        }}
      </SectionBody>
    </section>
    {canViewDiscoveries ? <RecentDiscoveries /> : null}
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6" aria-label="Contact activity period"><h2 className="text-lg font-semibold">Contact activity period</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">This filter uses Nepal time and changes contact activity and employee contact counts only.</p><div className="mt-4 flex flex-wrap items-end gap-3"><label className="text-sm">Period<select className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-950" value={preset} onChange={(event) => setPreset(event.target.value)}><option value="thisMonth">This Month</option><option value="last7">Last 7 days</option><option value="last30">Last 30 days</option><option value="custom">Custom</option></select></label>{preset === "custom" ? <><label className="text-sm">From<input className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-950" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label className="text-sm">To<input className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-950" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label></> : null}<button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" onClick={applyPeriod} type="button">Apply</button></div></section>
    {periodError ? <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{periodError}</p> : null}
    <div className="mt-8"><SectionBody state={contact} emptyMessage="Contact activity is unavailable for your permissions.">{(data) => <div className="app-metric-grid"><MetricCard label={`Contact Logs · ${data.period.label}`} value={data.totalLogs} description="Logged contacts in the selected Nepal-time period." href={contactHref(data.period)} /><MetricCard label={`Discoveries Contacted · ${data.period.label}`} value={data.uniqueDiscoveries} description="Distinct active Discoveries with a Contact Log in the selected period." href={`${contactHref(data.period)}&view=discoveries`} /></div>}</SectionBody></div>
    {canViewMigration ? <AnalyticsSection title="Migration review" description="Admin review queues for the four-state workflow."><SectionBody state={migration} emptyMessage="Migration review is unavailable.">{(items) => <div className="app-metric-grid">{items.map((item) => <MetricCard key={item.key} label={item.label} value={item.count} description="Current records in this migration queue." href={item.href} />)}</div>}</SectionBody></AnalyticsSection> : null}
    <div className="app-dashboard-panels"><AnalyticsSection title="Current Discovery states" description="Current workflow phases and Rejected; the date filter does not change these totals."><SectionBody state={phase} emptyMessage="Discovery state data is unavailable for your permissions.">{(items) => <InteractiveChart items={items.map((item) => ({ ...item, href: `/app/discoveries?status=${item.key}` }))} emptyMessage="No current Discoveries yet." />}</SectionBody></AnalyticsSection><AnalyticsSection title="Contact activity" description="Contact Logs by Nepal-time date in the selected period. Select a bar to inspect its count."><SectionBody state={contact} emptyMessage="Contact activity is unavailable for your permissions.">{(data) => <InteractiveChart key={applied} items={data.buckets.map((bucket) => ({ ...bucket, href: contactHref(data.period, bucket) }))} emptyMessage="No Contact Logs in this period." />}</SectionBody></AnalyticsSection><AnalyticsSection title="Task status" description="Current Task states; overdue is a subset of pending, computed from due dates."><SectionBody state={tasks} emptyMessage="Task data is unavailable for your permissions.">{(items) => <InteractiveChart items={items.map((item) => ({ ...item, href: item.key === "PENDING" ? "/app/dashboard/pendingTasks" : item.key === "OVERDUE" ? "/app/dashboard/overdueTasks" : `/app/dashboard/task-status?status=${item.key}` }))} emptyMessage="No Tasks yet." />}</SectionBody></AnalyticsSection></div>
    {canViewStaff ? <AnalyticsSection title="Employee activity" description="Visible only with staff analytics permission. Contacts, claim reviews, and verifications use the selected period; assigned pending Tasks are current state. Each domain also requires its own view permission."><SectionBody state={staff} emptyMessage="Employee data is unavailable for your permissions.">{(rows) => rows.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead><tr className="border-b border-slate-200 dark:border-slate-800"><th className="py-2 pr-4">Employee</th><th className="px-4 py-2">Contact Logs</th><th className="px-4 py-2">Pending Tasks assigned</th><th className="px-4 py-2">Claims reviewed</th><th className="px-4 py-2">Verifications</th></tr></thead><tbody>{rows.map((row) => <tr className="border-b border-slate-100 dark:border-slate-800" key={row.key}><th className="py-2 pr-4 font-medium">{row.name}</th><td className="px-4 py-2">{row.contactLogs ?? "—"}</td><td className="px-4 py-2">{row.pendingTasks ?? "—"}</td><td className="px-4 py-2">{row.claimsReviewed ?? "—"}</td><td className="px-4 py-2">{row.verifications ?? "—"}</td></tr>)}</tbody></table></div> : <EmptyState message="No employee activity in this period." />}</SectionBody></AnalyticsSection> : null}
  </PageContainer>;
}

"use client";

import { useEffect, useState, type FormEvent } from "react";

import { PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import {
  PageContainer,
  PageHeader,
} from "@/components/app-shell/page-primitives";
import {
  getErrorMessage,
  InlineError,
  inputClassName,
  requestJson,
} from "@/components/discovery/management-shared";
import type {
  AnalyticsRangePreset,
  CountBreakdown,
  OperationalAnalytics,
} from "@/server/analytics/analytics-types";
import { readViewState, useHydrated, useRememberedScroll, viewDate, writeViewState } from "@/lib/view-state";

import {
  AnalyticsSection,
  BreakdownChart,
  EmptyState,
  MetricCard,
} from "./analytics-visuals";

type AnalyticsView = { preset: AnalyticsRangePreset; customFrom: string; customTo: string; appliedQuery: string };

function parseAnalyticsView(value: unknown, fallback: AnalyticsView): AnalyticsView {
  if (!value || typeof value !== "object") return fallback;
  const saved = value as Record<string, unknown>;
  const presets: AnalyticsRangePreset[] = ["last7", "last30", "last90", "thisYear", "custom"];
  const preset = presets.includes(saved.preset as AnalyticsRangePreset) ? saved.preset as AnalyticsRangePreset : fallback.preset;
  const customFrom = viewDate(saved.customFrom) || fallback.customFrom;
  const customTo = viewDate(saved.customTo) || fallback.customTo;
  const query = new URLSearchParams(typeof saved.appliedQuery === "string" ? saved.appliedQuery : "");
  const queryPreset = query.get("preset") as AnalyticsRangePreset | null;
  const queryFrom = viewDate(query.get("from"));
  const queryTo = viewDate(query.get("to"));
  const customDays = (Date.parse(`${queryTo}T00:00:00Z`) - Date.parse(`${queryFrom}T00:00:00Z`)) / 86_400_000 + 1;
  const appliedQuery = queryPreset === "custom" && queryFrom && queryTo && queryFrom <= queryTo && customDays <= 366
    ? new URLSearchParams({ preset: "custom", from: queryFrom, to: queryTo }).toString()
    : queryPreset && queryPreset !== "custom" && presets.includes(queryPreset) ? new URLSearchParams({ preset: queryPreset }).toString() : fallback.appliedQuery;
  return { preset, customFrom, customTo, appliedQuery };
}

export function AnalyticsDashboard({ initialData, userId }: { initialData: OperationalAnalytics; userId: string }) {
  const viewKey = `neptrails:view:${userId}:analytics`;
  const hydrated = useHydrated();
  const initialQuery = new URLSearchParams({ preset: initialData.range.preset }).toString();
  const [rememberedView] = useState(() => {
    const fallback: AnalyticsView = { preset: initialData.range.preset, customFrom: initialData.range.customFrom ?? initialData.range.from.slice(0, 10), customTo: initialData.range.customTo ?? inclusiveEndDate(initialData.range.toExclusive), appliedQuery: initialQuery };
    return readViewState(viewKey, fallback, (value) => parseAnalyticsView(value, fallback));
  });
  const [data, setData] = useState(initialData);
  const [preset, setPreset] = useState<AnalyticsRangePreset>(rememberedView.preset);
  const [customFrom, setCustomFrom] = useState(rememberedView.customFrom);
  const [customTo, setCustomTo] = useState(rememberedView.customTo);
  const [appliedQuery, setAppliedQuery] = useState(rememberedView.appliedQuery);
  const [refreshKey, setRefreshKey] = useState(0);
  const [firstRestorePending, setFirstRestorePending] = useState(rememberedView.appliedQuery !== initialQuery);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { preset, customFrom, customTo, appliedQuery } satisfies AnalyticsView);
  }, [hydrated, viewKey, preset, customFrom, customTo, appliedQuery]);
  useRememberedScroll(viewKey, hydrated && !firstRestorePending && !isLoading);

  useEffect(() => {
    if (!hydrated || (appliedQuery === initialQuery && refreshKey === 0)) return;
    const controller = new AbortController();
    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const result = await requestJson<{ analytics: OperationalAnalytics }>(
          `/api/analytics/overview?${appliedQuery}`,
          { cache: "no-store", signal: controller.signal },
        );
        setData(result.analytics);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load analytics."));
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setFirstRestorePending(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [hydrated, appliedQuery, refreshKey, initialQuery]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams({ preset });
    if (preset === "custom") {
      query.set("from", customFrom);
      query.set("to", customTo);
    }
    setAppliedQuery(query.toString());
    setRefreshKey((value) => value + 1);
  }

  const hasAnySection = Boolean(
    data.discoveries || data.contacts || data.tasks || data.claims || data.verifications || data.sources,
  );

  if (!hydrated || firstRestorePending) return <PageLoadingSkeleton label="Restoring Analytics view…" />;

  return (
    <PageContainer>
      <PageHeader
        description="Factual operational reporting from this standalone system. Current-state panels are explicitly separated from events in the selected UTC range."
        eyebrow="Reporting"
        title="Analytics"
      />

      <form className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm" onSubmit={applyRange}>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
          <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Date range</span><select className={inputClassName} onChange={(event) => setPreset(event.target.value as AnalyticsRangePreset)} value={preset}><option value="last7">Last 7 days</option><option value="last30">Last 30 days</option><option value="last90">Last 90 days</option><option value="thisYear">This year</option><option value="custom">Custom</option></select></label>
          <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">From</span><input className={inputClassName} disabled={preset !== "custom"} onChange={(event) => setCustomFrom(event.target.value)} required={preset === "custom"} type="date" value={customFrom} /></label>
          <label><span className="text-sm font-medium text-slate-800 dark:text-slate-200">To</span><input className={inputClassName} disabled={preset !== "custom"} onChange={(event) => setCustomTo(event.target.value)} required={preset === "custom"} type="date" value={customTo} /></label>
          <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={isLoading} type="submit">{isLoading ? "Loading…" : "Apply"}</button>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Selected period: {data.range.label}. Event boundaries use {data.range.boundarySemantics}. Current-state panels are independent of this range.</p>
      </form>
      {error ? <div className="mt-6"><InlineError message={error} /></div> : null}

      {data.overview.length ? (
        <section aria-label="Analytics overview" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {data.overview.map((item) => <MetricCard description={metricSemantics(item.semantics, data.range.label)} key={item.key} label={item.label} value={item.value} />)}
        </section>
      ) : null}

      {!hasAnySection ? <div className="mt-8"><EmptyState message="Analytics access is active, but your current permissions do not allow any operational data sections." /></div> : null}

      {data.discoveries ? (
        <AnalyticsSection description="Current status, Type, and directly assigned Area use active Discoveries now. Status percentages use Active Discoveries as the denominator. Status transitions and created counts use the selected event range." title="Discovery">
          <div className="grid gap-8 xl:grid-cols-3">
            <ChartPanel title="Current status"><BreakdownChart emptyMessage="No Discovery data yet." items={data.discoveries.statusBreakdown.map((item) => ({ ...item, label: `${item.label} · ${item.shareOfActive}% of active` }))} /></ChartPanel>
            <ChartPanel title="By Type"><BreakdownChart emptyMessage="No active Discoveries have Type data." items={withInactiveLabels(data.discoveries.typeBreakdown)} /></ChartPanel>
            <ChartPanel title="By directly assigned Area"><BreakdownChart emptyMessage="No active Discoveries have Area data." items={withInactiveLabels(data.discoveries.areaBreakdown)} /></ChartPanel>
          </div>
          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <ChartPanel title={`Transitions by new status · ${data.range.label}`}><BreakdownChart emptyMessage="No status transitions in this period." items={data.discoveries.transitionsByNewStatus} /></ChartPanel>
            <div><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Transition paths</h3>{data.discoveries.transitionPairs.length ? <div className="mt-3 overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="text-xs uppercase text-slate-500 dark:text-slate-400"><tr><th className="py-2 pr-4">From</th><th className="px-4 py-2">To</th><th className="py-2 pl-4 text-right">Count</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{data.discoveries.transitionPairs.map((item) => <tr key={`${item.previousStatus ?? "INITIAL"}:${item.newStatus}`}><td className="py-2 pr-4">{formatEnum(item.previousStatus ?? "Initial")}</td><td className="px-4 py-2">{formatEnum(item.newStatus)}</td><td className="py-2 pl-4 text-right tabular-nums">{item.count}</td></tr>)}</tbody></table></div> : <div className="mt-3"><EmptyState message="No status transition paths in this period." /></div>}</div>
          </div>
        </AnalyticsSection>
      ) : null}

      {data.contacts ? (
        <AnalyticsSection description={`Contact Logs use contactedAt in ${data.range.label}. Unique Discoveries is distinct from total Contact Logs; attempt state and feedback remain separate.`} title="Contacts">
          <div className="mb-6 grid gap-4 sm:grid-cols-2"><MetricCard description="Contact event count in the selected range." label="Total Contact Logs" value={data.contacts.totalLogs} /><MetricCard description="Distinct active Discoveries with a Contact Log in the selected range." label="Unique Discoveries Contacted" value={data.contacts.uniqueDiscoveries} /></div>
          <div className="grid gap-8 xl:grid-cols-3"><ChartPanel title="Contact mode"><BreakdownChart emptyMessage="No Contacts in this period." items={data.contacts.contactMode} /></ChartPanel><ChartPanel title="Attempt state"><BreakdownChart emptyMessage="No Contact attempt states in this period." items={data.contacts.attemptState} /></ChartPanel><ChartPanel title="Feedback"><BreakdownChart emptyMessage="No Contact feedback in this period." items={data.contacts.outcome} /></ChartPanel></div>
        </AnalyticsSection>
      ) : null}

      {data.tasks ? (
        <AnalyticsSection description="Current Task state is independent of the selected range. Created and completed counts use createdAt and completedAt respectively." title="Tasks">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><MetricCard description="Current, active Tasks with Pending status." label="Pending" value={data.tasks.pending} /><MetricCard description="Pending Tasks with dueAt before server current time." label="Overdue" value={data.tasks.overdue} /><MetricCard description={`Tasks created in ${data.range.label}.`} label="Created" value={data.tasks.createdInRange} /><MetricCard description={`Tasks completed in ${data.range.label}.`} label="Completed" value={data.tasks.completedInRange} /></div>
          <div className="mt-6"><BreakdownChart emptyMessage="No active Task data yet." items={data.tasks.current} /></div>
        </AnalyticsSection>
      ) : null}

      {data.claims ? (
        <AnalyticsSection description="Pending is current state. Requested uses requestedAt; Approved and Rejected use reviewedAt in the selected range." title="Claims / Ownership">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><MetricCard description="Claims currently awaiting review." label="Pending Claims" value={data.claims.pending} /><MetricCard description={`Claims requested in ${data.range.label}.`} label="Requested" value={data.claims.requestedInRange} /><MetricCard description={`Claims approved in ${data.range.label}.`} label="Approved" value={data.claims.approvedInRange} /><MetricCard description={`Claims rejected in ${data.range.label}.`} label="Rejected" value={data.claims.rejectedInRange} /></div>
        </AnalyticsSection>
      ) : null}

      {data.verifications ? (
        <AnalyticsSection description={`Verification events use verifiedAt in ${data.range.label}; they are distinct from current Discovery workflow status.`} title="Verification">
          <BreakdownChart emptyMessage="No Verifications in this period." items={data.verifications.results} />
        </AnalyticsSection>
      ) : null}

      {data.sources ? (
        <AnalyticsSection description={data.sources.semantics} title="Sources">
          <BreakdownChart emptyMessage="No Source records are linked to active Discoveries." items={data.sources.sourceTypes} />
        </AnalyticsSection>
      ) : null}

      <AnalyticsSection description={`Deterministic ${data.range.bucketSize} UTC buckets. The table is the accessible numeric representation of the time-series chart.`} title="Activity over time">
        {data.timeSeries.series.length ? <div className="overflow-x-auto"><table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm"><caption className="sr-only">Operational events grouped by {data.range.bucketSize} UTC bucket</caption><thead className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400"><tr><th className="py-3 pr-4">Bucket start</th>{data.timeSeries.series.map((series) => <th className="px-4 py-3 text-right" key={series.key}>{series.label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{data.timeSeries.buckets.map((bucket) => <tr key={bucket.start}><th className="py-2 pr-4 font-medium text-slate-800 dark:text-slate-200" scope="row">{bucket.label}</th>{data.timeSeries.series.map((series) => <td className="px-4 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300" key={series.key}>{bucket.values[series.key] ?? 0}</td>)}</tr>)}</tbody></table></div> : <EmptyState message="No dated operational events are available for your permitted sections in this period." />}
      </AnalyticsSection>
    </PageContainer>
  );
}

function ChartPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3><div className="mt-3">{children}</div></div>;
}

function withInactiveLabels(items: Array<CountBreakdown & { isActive: boolean | null }>): CountBreakdown[] {
  return items.map((item) => ({ ...item, label: item.isActive === false ? `${item.label} (inactive)` : item.label }));
}

function metricSemantics(value: "current" | "event" | "historical", range: string) {
  if (value === "current") return "Current state; independent of the selected date range.";
  if (value === "historical") return "Historical activity across the current active Discovery set.";
  return `Event count for ${range}.`;
}

function inclusiveEndDate(toExclusive: string) {
  return new Date(new Date(toExclusive).getTime() - 1).toISOString().slice(0, 10);
}

function formatEnum(value: string) {
  return value.toLowerCase().split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

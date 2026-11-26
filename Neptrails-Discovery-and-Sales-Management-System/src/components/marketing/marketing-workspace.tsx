"use client";

import Link from "next/link";
import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import { ArrowUpRight, CheckCircle2, Lightbulb, MapPinned, ShieldCheck, Target, TrendingUp } from "lucide-react";
import { PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { AnalyticsSection, BreakdownChart, EmptyState, MetricCard } from "@/components/analytics/analytics-visuals";
import { getErrorMessage, InlineError, inputClassName, requestJson } from "@/components/discovery/management-shared";
import { buildMarketingInsights, formatMarketingStatus, type MarketingData } from "@/lib/marketing";
import { readViewState, useHydrated, useRememberedScroll, viewDate, writeViewState } from "@/lib/view-state";
import type { AnalyticsRangePreset, CountBreakdown } from "@/server/analytics/analytics-types";
import { MarketingPlanner } from "./marketing-planner";

const tabs = [
  { key: "overview", label: "Overview & actions", icon: Target },
  { key: "geography", label: "Areas & Trail Routes", icon: MapPinned },
  { key: "audience", label: "Audience & channels", icon: TrendingUp },
  { key: "planning", label: "Forecast & experiments", icon: Lightbulb },
  { key: "handoffs", label: "Teams & data roadmap", icon: ShieldCheck },
] as const;

type MarketingTab = (typeof tabs)[number]["key"];
type MarketingView = { tab: MarketingTab; preset: AnalyticsRangePreset; from: string; to: string; appliedQuery: string };

function parseMarketingView(value: unknown, fallback: MarketingView): MarketingView {
  if (!value || typeof value !== "object") return fallback;
  const saved = value as Record<string, unknown>;
  const tab = tabs.some((item) => item.key === saved.tab) ? saved.tab as MarketingTab : fallback.tab;
  const presets: AnalyticsRangePreset[] = ["last7", "last30", "last90", "thisYear", "custom"];
  const preset = presets.includes(saved.preset as AnalyticsRangePreset) ? saved.preset as AnalyticsRangePreset : fallback.preset;
  const from = viewDate(saved.from) || fallback.from;
  const to = viewDate(saved.to) || fallback.to;
  const query = new URLSearchParams(typeof saved.appliedQuery === "string" ? saved.appliedQuery : "");
  const queryPreset = query.get("preset") as AnalyticsRangePreset | null;
  const queryFrom = viewDate(query.get("from"));
  const queryTo = viewDate(query.get("to"));
  const days = (Date.parse(`${queryTo}T00:00:00Z`) - Date.parse(`${queryFrom}T00:00:00Z`)) / 86_400_000 + 1;
  const appliedQuery = queryPreset === "custom" && queryFrom && queryTo && queryFrom <= queryTo && days <= 366
    ? new URLSearchParams({ preset: "custom", from: queryFrom, to: queryTo }).toString()
    : queryPreset && queryPreset !== "custom" && presets.includes(queryPreset) ? new URLSearchParams({ preset: queryPreset }).toString() : fallback.appliedQuery;
  return { tab, preset, from, to, appliedQuery };
}

export function MarketingWorkspace({ initialData, userId }: { initialData: MarketingData; userId: string }) {
  const viewKey = `neptrails:view:${userId}:marketing`;
  const hydrated = useHydrated();
  const initialQuery = new URLSearchParams({ preset: initialData.analytics.range.preset }).toString();
  const [rememberedView] = useState(() => {
    const fallback: MarketingView = { tab: "overview", preset: initialData.analytics.range.preset, from: initialData.analytics.range.from.slice(0, 10), to: initialData.analytics.range.toExclusive.slice(0, 10), appliedQuery: initialQuery };
    return readViewState(viewKey, fallback, (value) => parseMarketingView(value, fallback));
  });
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<MarketingTab>(rememberedView.tab);
  const [preset, setPreset] = useState<AnalyticsRangePreset>(rememberedView.preset);
  const [from, setFrom] = useState(rememberedView.from);
  const [to, setTo] = useState(rememberedView.to);
  const [appliedQuery, setAppliedQuery] = useState(rememberedView.appliedQuery);
  const [refreshKey, setRefreshKey] = useState(0);
  const [firstRestorePending, setFirstRestorePending] = useState(rememberedView.appliedQuery !== initialQuery);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { tab, preset, from, to, appliedQuery } satisfies MarketingView);
  }, [hydrated, viewKey, tab, preset, from, to, appliedQuery]);
  useRememberedScroll(viewKey, hydrated && !firstRestorePending && !loading);

  useEffect(() => {
    if (!hydrated || (appliedQuery === initialQuery && refreshKey === 0)) return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await requestJson<{ marketing: MarketingData }>(`/api/marketing/overview?${appliedQuery}`, { cache: "no-store", signal: controller.signal });
        if (!controller.signal.aborted) setData(result.marketing);
      } catch (cause) {
        if (!controller.signal.aborted) setError(getErrorMessage(cause, "Unable to refresh Marketing."));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setFirstRestorePending(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [hydrated, appliedQuery, refreshKey, initialQuery]);

  function refresh(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams({ preset });
    if (preset === "custom") { query.set("from", from); query.set("to", to); }
    setAppliedQuery(query.toString());
    setRefreshKey((value) => value + 1);
  }

  if (!hydrated || firstRestorePending) return <PageLoadingSkeleton label="Restoring Marketing view…" />;
  const a = data.analytics;
  return <PageContainer>
    <PageHeader eyebrow="Workspace / Partner growth" title="Marketing" description="Turn sales evidence into better targeting, clearer messages, and measurable experiments. Your standalone partner-marketing workspace." />
    <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
      <span className="inline-flex items-center gap-2 font-semibold"><CheckCircle2 size={16} /> Live system data</span>
      <span>Read-only insights · Human decisions · No campaign sending</span>
    </div>
    <form className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5" onSubmit={refresh}>
      <div className="flex flex-wrap items-end gap-4">
        <label className="min-w-44 flex-1"><span className="text-sm font-medium">Sales activity period</span><select className={inputClassName} value={preset} onChange={(event) => setPreset(event.target.value as AnalyticsRangePreset)}><option value="last7">Last 7 days</option><option value="last30">Last 30 days</option><option value="last90">Last 90 days</option><option value="thisYear">This year</option><option value="custom">Custom</option></select></label>
        {preset === "custom" ? <><label><span className="text-sm font-medium">From (UTC)</span><input type="date" required value={from} onChange={(event) => setFrom(event.target.value)} className={inputClassName} /></label><label><span className="text-sm font-medium">Through (UTC)</span><input type="date" required value={to} onChange={(event) => setTo(event.target.value)} className={inputClassName} /></label></> : null}
        <button className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={loading} type="submit">{loading ? "Refreshing…" : "Apply / refresh"}</button>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">Showing {a.range.label}: {utc(a.range.from)} to {utc(a.range.toExclusive)} (end exclusive; future dates capped at refresh time). Current status, audience, and data-quality panels are snapshots now, not historical snapshots.</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">Last refreshed {utc(a.generatedAt)}.</p>
    </form>
    {error ? <div className="mt-4" role="alert"><InlineError message={error} /><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">The last successful snapshot remains below; the new period has not been applied.</p></div> : null}
    <nav aria-label="Marketing sections" className="mt-6 flex flex-wrap gap-2">
      {tabs.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`inline-flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-semibold ${tab === key ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950"}`}><Icon size={16} aria-hidden="true" />{label}</button>)}
    </nav>
    {tab === "handoffs" ? <MarketingHandoffs /> : !a.discoveries || !data.signals ? <div className="mt-8"><EmptyState message="Marketing access is enabled, but DISCOVERY_VIEW is needed to see property insights. Contact, Task, and Source sections also respect their separate view permissions." /></div> : <>
      {tab === "overview" ? <MarketingOverview data={data} onOpenGeography={() => setTab("geography")} /> : null}
      {tab === "geography" ? <MarketingGeography data={data} /> : null}
      {tab === "audience" ? <MarketingAudience data={data} /> : null}
      {tab === "planning" ? <MarketingPlanner data={data} /> : null}
    </>}
  </PageContainer>;
}

export function MarketingOverview({ data, onOpenGeography }: { data: MarketingData; onOpenGeography?: () => void }) {
  const { analytics: a, signals: s } = data;
  if (!a.discoveries || !s) return null;
  const insights = buildMarketingInsights(data);
  const current = (status: string) => a.discoveries!.statusBreakdown.find((item) => item.key === status)?.count ?? 0;
  return <>
    <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Marketing metrics">
      <MetricCard label="Properties in the database" value={a.discoveries.active} description="Not soft-deleted; includes non-prospect workflow states. Not a consented marketing audience." />
      <MetricCard label="Verification & Contact" value={current("VERIFICATION_CONTACT")} description="Current Phase 1 records; not a measured conversion rate." />
      {a.contacts ? <MetricCard label="Sales conversations / attempts" value={a.contacts.totalLogs} description="Contact Logs by contactedAt in the selected period. Includes unsuccessful attempts and repeat contacts." /> : <AccessNote permission="CONTACT_VIEW" title="Sales contact activity" />}
      {a.tasks ? <MetricCard label="Overdue follow-up tasks" value={a.tasks.overdue} description="Current pending tasks with dueAt before refresh time; excludes deleted tasks and properties." /> : <AccessNote permission="TASK_VIEW" title="Follow-up workload" />}
    </section>
    <AnalyticsSection title="Area & trail-route readiness" description="Two separate targeting dimensions: geographic Area and one or more trail routes per property. Missing assignments remain unknown, never inferred.">
      <GeographyCoverage data={data} />
      {onOpenGeography ? <button type="button" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300" onClick={onOpenGeography}>Explore Areas & Trail Routes <ArrowUpRight size={16} /></button> : null}
    </AnalyticsSection>
    <AnalyticsSection title="Risks & next best actions" description="Rules-based suggestions with visible evidence and a measure to track. These are not AI predictions, and accepting an idea does not change any records.">
      {insights.length ? <div className="grid gap-4 lg:grid-cols-2">{insights.map((item) => <article key={item.key} className="rounded-xl border border-slate-200 dark:border-slate-800 p-5">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.priority === "High" ? "bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"}`}>{item.priority} priority</span>
        <h3 className="mt-3 font-semibold text-slate-950 dark:text-slate-100">{item.title}</h3><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{item.evidence}</p>
        <p className="mt-3 text-sm leading-6 text-slate-800 dark:text-slate-200">{item.action}</p><p className="mt-3 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">Track: {item.measure}</p>
      </article>)}</div> : <EmptyState message={a.discoveries.active ? "No flags from these specific checks. This is not an assessment of every marketing risk." : "No properties yet. Add real Discovery and sales records to generate evidence-backed actions."} />}
    </AnalyticsSection>
    <div className="grid gap-x-6 xl:grid-cols-2">
      <AnalyticsSection title="Current partner pipeline" description="Where properties are now. Not a conversion funnel. Listed / Bookable are manually recorded internal states."><BreakdownChart items={a.discoveries.statusBreakdown.map((item) => ({ ...item, label: formatMarketingStatus(item.key) }))} emptyMessage="No current pipeline data." /></AnalyticsSection>
      <AnalyticsSection title="Stages actually reached" description="Unique properties with a recorded entry into each stage during this period. Re-entry is counted once per stage; missing earlier history is never invented.">
        <BreakdownChart items={s.history} emptyMessage="No stage-history evidence in this period. Imported current statuses do not prove earlier stages were reached." />
        <p className="mt-4 text-xs leading-5 text-slate-500 dark:text-slate-400">Stage counts may overlap and are not a single acquisition cohort. They cannot be divided to claim stage-to-stage conversion.</p>
      </AnalyticsSection>
    </div>
    <AnalyticsSection title="Sales handoff shortlist" description="Up to 10 properties manually rated 4–5 / 5 in Discovered, Contacted, Follow-Up or Interested, oldest updated first. A review queue, not an automatic campaign list or predicted success score.">
      {s.prospects.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500 dark:text-slate-400"><tr><th className="py-3 pr-4">FID</th><th className="px-4 py-3">Property Name</th><th className="px-4 py-3">Detail</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Manual rating</th><th className="px-4 py-3">Review</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{s.prospects.map((p) => <tr key={p.id}><td className="py-3 pr-4">{p.fid}</td><td className="px-4 py-3 font-medium">{p.propertyName || "—"}</td><td className="px-4 py-3">{p.name || "—"}</td><td className="px-4 py-3">{formatMarketingStatus(p.status)}</td><td className="px-4 py-3">{p.onboardingLikelihood} / 5</td><td className="px-4 py-3"><Link className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300" href={`/app/discoveries/${p.id}${a.contacts ? "/call-info" : ""}`}>Open <ArrowUpRight size={14} /></Link></td></tr>)}</tbody></table></div> : <EmptyState message="No properties match this manual-rating shortlist. No sample leads are generated." />}
    </AnalyticsSection>
  </>;
}

function GeographyCoverage({ data }: { data: MarketingData }) {
  const { analytics: a, signals: s } = data;
  if (!a.discoveries || !s) return null;
  const total = a.discoveries.active;
  return <div className="grid gap-4 sm:grid-cols-2">
    <MetricCard label="Properties with an Area" value={total - s.quality.missingArea} description={`${s.quality.missingArea} of ${total} unassigned. Direct Area assignment, not address text or a parent-area rollup.`} />
    <MetricCard label="Properties with a Trail Route" value={total - s.quality.missingTrailRoutes} description={`${s.quality.missingTrailRoutes} of ${total} unassigned. Each property counted once here, even with multiple routes.`} />
  </div>;
}

export function MarketingGeography({ data }: { data: MarketingData }) {
  const { analytics: a, signals: s } = data;
  if (!a.discoveries || !s) return null;
  const assignedAreas = a.discoveries.active - s.quality.missingArea;
  return <>
    <AnalyticsSection title="Areas & Trail Routes" description="Core marketing segments for partner coverage, local messaging, and route-focused planning. Current inventory across all non-deleted properties; independent of the sales activity period.">
      <GeographyCoverage data={data} />
      <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{s.trailRoutes.length} shared routes with assigned properties. Route names come from Discovery → Trail Routes. Existing connections remain included when a route is inactive.</p>
    </AnalyticsSection>
    <div className="grid gap-x-6 xl:grid-cols-2">
      <AnalyticsSection title="Property coverage by Area" description="Direct Area assignment only. Inactive assigned Areas remain visible. Counts describe this database, not the size of the market.">
        {assignedAreas > 0 ? <AudienceChart items={a.discoveries.areaBreakdown} /> : <EmptyState message="No Area assignments yet. Create real Areas in Discovery Areas, then select an Area when editing a property. Existing addresses are not changed or used to guess an Area." />}
      </AnalyticsSection>
      <AnalyticsSection title="Property coverage by Trail Route" description="Unique properties per recorded route. A property on several routes appears once in each; adding the bars can exceed the number of properties.">
        {s.trailRoutes.length ? <AudienceChart items={s.trailRoutes} /> : <EmptyState message="No Trail Route assignments yet. Open a property, choose Edit Discovery, and select the relevant routes from the shared catalogue. No example route data has been added." />}
      </AnalyticsSection>
    </div>
    <AnalyticsSection title="Area × Trail Route" description="Use the intersection to review where your recorded partner coverage is concentrated. Missing Area stays visible; no geographic relationship is inferred from a route name.">
      {s.areaRoutes.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500 dark:text-slate-400"><tr><th scope="col" className="py-3 pr-4">Area</th><th scope="col" className="px-4 py-3">Trail Route</th><th scope="col" className="px-4 py-3">Properties</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{s.areaRoutes.map((row) => <tr key={JSON.stringify([row.areaId, row.routeKey])}><td className="py-3 pr-4">{row.areaName ?? "Area not assigned"}{row.areaIsActive === false ? " (inactive)" : ""}</td><th scope="row" className="px-4 py-3 font-medium">{row.routeName}</th><td className="px-4 py-3 tabular-nums">{row.count}</td></tr>)}</tbody></table></div> : <EmptyState message="Area/route comparisons will appear after real route assignments are saved. Missing data is not evidence of low demand or poor performance." />}
    </AnalyticsSection>
    <AnalyticsSection title="Build useful geographic evidence" description="Start with accurate assignments; expand analysis only when supporting data exists.">
      <div className="grid gap-4 lg:grid-cols-3">{[
        ["1 · Sales records the coverage", "Confirm the property's Area and all relevant trail routes. Save them in Edit Discovery; preserve the original address and source information."],
        ["2 · Marketing reviews the segments", "Compare coverage and missing assignments here. Use local context for a proposal, then have a manager review the audience and contact consent before outreach."],
        ["3 · Add deeper route data later", "Seasonal demand, traveler profiles, access conditions and campaign outcomes need verified datasets. Route safety, visitor demand and ROI are not predicted here."],
      ].map(([title, detail]) => <article key={title} className="rounded-xl border border-slate-200 dark:border-slate-800 p-5"><h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">{detail}</p></article>)}</div>
      <Link href="/app/discoveries" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">Open property records <ArrowUpRight size={16} /></Link>
    </AnalyticsSection>
  </>;
}

export function MarketingAudience({ data }: { data: MarketingData }) {
  const { analytics: a, signals: s } = data;
  if (!a.discoveries || !s) return null;
  return <>
    <div className="grid gap-x-6 xl:grid-cols-2">
      <AnalyticsSection title="Audience by property type" description="Current properties, including unassigned Types. Use this inventory to plan relevant partner messaging, not estimate market demand."><AudienceChart items={a.discoveries.typeBreakdown} /></AnalyticsSection>
      <AnalyticsSection title="Audience by area" description="Directly assigned Area only; child Areas are not rolled into parents. Counts describe your database, not market size."><AudienceChart items={a.discoveries.areaBreakdown} /></AnalyticsSection>
    </div>
    <AnalyticsSection title="Channels & sales feedback" description="Recorded contact modes, attempt states, and outcomes during the selected period. Free-text labels are shown as recorded, not automatically interpreted as success or objections.">
      {a.contacts ? <div className="grid gap-8 lg:grid-cols-3"><Panel title="Contact modes"><AudienceChart items={a.contacts.contactMode} /></Panel><Panel title="Attempt states"><AudienceChart items={a.contacts.attemptState} /></Panel><Panel title="Recorded outcomes"><AudienceChart items={a.contacts.outcome} /></Panel></div> : <AccessNote permission="CONTACT_VIEW" title="Contact channels and feedback" />}
      <p className="mt-5 text-xs leading-5 text-slate-500 dark:text-slate-400">Contact volume is not channel effectiveness. There is no campaign attribution, ad spend, click, or booking data here. Full conversations and unapproved AI findings are not analyzed by this workspace.</p>
    </AnalyticsSection>
    <div className="grid gap-x-6 xl:grid-cols-2">
      <AnalyticsSection title="Discovery sources" description="Current Source record counts. A property can have multiple sources; these are not unique acquired partners or attributed conversions.">{a.sources ? <AudienceChart items={a.sources.sourceTypes} /> : <AccessNote permission="SOURCE_VIEW" title="Source analysis" />}</AnalyticsSection>
      <AnalyticsSection title="Sales assessment coverage" description="Staff-entered onboarding likelihood. Ratings are subjective 1–5 assessments, never calibrated probabilities."><BreakdownChart items={s.likelihood} emptyMessage="No manual assessments yet." /></AnalyticsSection>
    </div>
    <AnalyticsSection title="Data readiness" description="Current missing-field counts across all non-deleted properties. Counts overlap; they are not a combined risk score.">
      <BreakdownChart items={[
        { key: "phone", label: "No recorded directory number", count: s.quality.missingPhone },
        { key: "owner", label: "Missing Owner Name", count: s.quality.missingOwner },
        { key: "property", label: "Missing Property Name", count: s.quality.missingPropertyName },
        { key: "area", label: "Missing Area", count: s.quality.missingArea },
        { key: "routes", label: "Missing Trail Route", count: s.quality.missingTrailRoutes },
        { key: "type", label: "Missing Type", count: s.quality.missingType },
        { key: "stale", label: "Record not updated in 30 days", count: s.quality.staleRecords },
      ]} emptyMessage="No gaps found by these checks." />
      <p className="mt-4 text-xs leading-5 text-slate-500 dark:text-slate-400">Numbers include preserved legacy slots. Source phone is used only when no directory has been saved; an explicitly cleared directory stays empty. Presence does not validate a number or authorize marketing contact.</p>
    </AnalyticsSection>
  </>;
}

export function MarketingHandoffs() {
  return <>
    <AnalyticsSection title="Sales → Marketing → management review" description="Separate responsibilities, shared verified records. This first release is a read-only Marketing workspace, not a deployed autonomous AI-agent team.">
      <div className="grid gap-4 md:grid-cols-2">{[
        ["Sales · source of evidence", "Maintains property details, contact outcomes, status history, assessments, and follow-ups. Marketing reads these records without replacing the sales workflow."],
        ["Marketing · analysis & proposals", "Uses segments, gaps, trends, and scenario assumptions to propose messaging and experiments. Recommendations are rules-based today; a separate AI marketing agent is a future opt-in addition."],
        ["Controller · human review for now", "A manager reviews audience, consent, workload, assumptions, budget and success measures before execution. No automated approvals, budgets, or agent orchestration are implemented."],
        ["Support · planned handoff", "Later: use approved property information and sales commitments to guide trekkers and visitors. Return recurring questions and service feedback to Sales and Marketing. Support access and its own workspace still need implementation."],
      ].map(([title, detail]) => <article className="rounded-xl border border-slate-200 dark:border-slate-800 p-5" key={title}><h3 className="font-semibold text-slate-950 dark:text-slate-100">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">{detail}</p></article>)}</div>
    </AnalyticsSection>
    <AnalyticsSection title="What unlocks the next marketing capabilities" description="These capabilities are planned, not fabricated from incomplete sales data. No external platform connection is enabled.">
      <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500 dark:text-slate-400"><tr><th className="py-3 pr-5">Capability</th><th className="px-5 py-3">Data / workflow needed</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{[
        ["Campaign planning & approval history", "Campaign records, owners, audience rules, consent / opt-outs, approval and result tracking."],
        ["Area- and route-focused marketing", "Manual property assignments are available now. Verified seasonal demand, traveler profiles and geographic campaign results are future datasets."],
        ["Channel effectiveness / cost per lead", "Campaign IDs on outreach, consistently defined leads, actual spend, and attribution windows."],
        ["Conversion & seasonality forecasts", "Dated cohorts, complete stage histories, enough observations across seasons, and backtesting."],
        ["Message and content recommendations", "Reviewed objections, approved brand claims, languages, audience needs, and experiment results."],
        ["Traveler demand / revenue / ROI", "Approved standalone demand and financial datasets. No main NepTrails booking integration is included."],
        ["Separate Sales and Marketing AI agents", "Bounded tools, permission checks, explicit external-data consent, evaluation and human approval. Existing Groq call extraction is unchanged."],
        ["Support feedback loop", "Support records, approved knowledge, escalation ownership and privacy-controlled sharing."],
      ].map(([capability, needs]) => <tr key={capability}><th scope="row" className="py-4 pr-5 font-medium text-slate-900 dark:text-slate-100">{capability}</th><td className="px-5 py-4 leading-6 text-slate-600 dark:text-slate-400">{needs}</td></tr>)}</tbody></table></div>
    </AnalyticsSection>
  </>;
}

export function AccessNote({ permission, title }: { permission: string; title: string }) {
  return <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 p-5"><h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3><p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Requires {permission}. Hidden data is not treated as zero.</p></div>;
}
function AudienceChart({ items }: { items: readonly (CountBreakdown & { isActive?: boolean | null })[] }) {
  const labeled = items.map((item) => ({ ...item, label: item.isActive === false ? `${item.label} (inactive)` : item.label }));
  return <><BreakdownChart items={labeled.slice(0, 8)} emptyMessage="No recorded data for this view." />{items.length > 8 ? <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-emerald-700 dark:text-emerald-300">Show remaining {items.length - 8} groups</summary><div className="mt-4"><BreakdownChart items={labeled.slice(8)} emptyMessage="No other nonzero groups." /></div></details> : null}</>;
}
function Panel({ title, children }: { title: string; children: ReactNode }) { return <div><h3 className="mb-4 text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h3>{children}</div>; }
function utc(value: string) { return `${value.slice(0, 16).replace("T", " ")} UTC`; }


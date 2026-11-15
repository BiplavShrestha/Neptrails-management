"use client";

import { useState } from "react";
import { AnalyticsSection, BreakdownChart, EmptyState } from "@/components/analytics/analytics-visuals";
import { inputClassName } from "@/components/discovery/management-shared";
import { calculateMarketingScenario, DAY_MS, type MarketingData } from "@/lib/marketing";

export function MarketingPlanner({ data }: { data: MarketingData }) {
  const [horizon, setHorizon] = useState(30);
  const [volume, setVolume] = useState("0");
  const [baselineRate, setBaselineRate] = useState("");
  const [proposedRate, setProposedRate] = useState("");
  const { analytics: a, signals: s } = data;
  const days = (Date.parse(a.range.toExclusive) - Date.parse(a.range.from)) / DAY_MS;
  const scenario = a.contacts ? calculateMarketingScenario(a.contacts.totalLogs, days, {
    horizonDays: horizon,
    volumeChangePercent: volume.trim() ? Number(volume) : NaN,
    baselineResponsePercent: baselineRate.trim() ? Number(baselineRate) : null,
    proposedResponsePercent: proposedRate.trim() ? Number(proposedRate) : null,
  }) : null;
  const previous = s?.previousContacts;
  const difference = a.contacts && previous != null ? a.contacts.totalLogs - previous : null;
  return <>
    <AnalyticsSection title="Sales activity trend" description="Recorded events in UTC buckets. Contact Logs include repeat attempts; new Discovery records may include imports, not newly acquired partners.">
      <ActivityChart data={data} />
      {a.contacts && previous != null && s ? <div className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 text-sm leading-6 text-slate-700 dark:text-slate-300">
        <strong>{a.contacts.totalLogs} Contact Logs</strong> this period vs <strong>{previous}</strong> in the preceding equal-duration window ({s.previousRange.from.slice(0, 16).replace("T", " ")} to {s.previousRange.toExclusive.slice(0, 16).replace("T", " ")} UTC, end exclusive).
        {difference !== null ? ` Change: ${difference > 0 ? "+" : ""}${difference} logs.` : ""} {previous === 0 ? "Percentage growth is unavailable with a zero baseline." : `Change: ${((difference! / previous) * 100).toFixed(1)}%.`} This is activity, not marketing impact.
      </div> : null}
    </AnalyticsSection>
    <AnalyticsSection title="What if we change the plan?" description="Planning estimates, not a trained forecast. Compare continuing the observed Contact Log pace with a hypothetical volume change. No automatic decision or record update.">
      {!a.contacts ? <EmptyState message="CONTACT_VIEW is required for an observed activity baseline. Hidden contact data cannot produce a forecast." /> : <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <label><span className="text-sm font-medium">Planning horizon</span><select className={inputClassName} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}><option value={7}>Next 7 days</option><option value={30}>Next 30 days</option><option value={90}>Next 90 days</option></select></label>
          <label><span className="text-sm font-medium">Assumed contact volume change (%)</span><input className={inputClassName} type="number" min={-100} max={200} value={volume} onChange={(e) => setVolume(e.target.value)} /></label>
          <label><span className="text-sm font-medium">Baseline response assumption (%)</span><input className={inputClassName} placeholder="Unknown — optional" type="number" min={0} max={100} step="any" value={baselineRate} onChange={(e) => setBaselineRate(e.target.value)} /></label>
          <label><span className="text-sm font-medium">Proposed response assumption (%)</span><input className={inputClassName} placeholder="Unknown — optional" type="number" min={0} max={100} step="any" value={proposedRate} onChange={(e) => setProposedRate(e.target.value)} /></label>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-600 dark:text-slate-400">Observed baseline: {a.contacts.totalLogs} logs ÷ {days.toFixed(2)} elapsed days. Expected contact logs = observed daily pace × horizon × volume factor. Response events = contact logs × your assumed response rate. Repeated responses are not unique partners.</p>
        {scenario ? <div aria-live="polite" className="mt-5">
          {scenario.limitedHistory ? <p className="mb-4 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-3 text-sm text-amber-900 dark:text-amber-200">Limited history: fewer than 20 logs or 7 elapsed days. This arithmetic is not enough evidence for a reliable forecast.</p> : null}
          <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="sr-only">Hypothetical scenario comparison</caption><thead className="border-b text-slate-600 dark:text-slate-400"><tr><th className="py-3 pr-4">Estimate</th><th className="px-4 py-3">Continue at observed pace</th><th className="px-4 py-3">Your proposed plan</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800"><tr><th scope="row" className="py-4 pr-4 font-medium">Contact logs over {horizon} days</th><td className="px-4 py-4">{estimate(scenario.baselineContacts)}</td><td className="px-4 py-4">{estimate(scenario.proposedContacts)}</td></tr><tr><th scope="row" className="py-4 pr-4 font-medium">Hypothetical response events</th><td className="px-4 py-4">{estimate(scenario.baselineResponses)}</td><td className="px-4 py-4">{estimate(scenario.proposedResponses)}</td></tr></tbody></table></div>
          <div className="mt-5"><BreakdownChart items={[{ key: "baseline", label: "Continue · estimated logs", count: Number(scenario.baselineContacts.toFixed(1)) }, { key: "proposed", label: "Proposed · estimated logs", count: Number(scenario.proposedContacts.toFixed(1)) }]} emptyMessage="No estimated activity at the recorded pace. Record real sales activity to establish a baseline." /></div>
        </div> : <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">Enter a volume change from −100 to 200, and optional response assumptions from 0 to 100.</p>}
        <p className="mt-5 text-xs leading-5 text-slate-500 dark:text-slate-400">No response rate is inferred from free text, current statuses, or manual 1–5 ratings. Blank means unknown, not zero. More volume does not prove better responses; capacity, consent, seasonality and repeat contacts can invalidate these assumptions. No confidence interval, revenue, ROI or booking prediction is claimed.</p>
      </>}
    </AnalyticsSection>
    <ExperimentWorksheet />
  </>;
}

export function ActivityChart({ data }: { data: MarketingData }) {
  const a = data.analytics;
  const series = [
    ...(a.discoveries ? [{ key: "discoveriesCreated" as const, label: "New Discovery records", color: "var(--chart-discoveries)" }] : []),
    ...(a.contacts ? [{ key: "contacts" as const, label: "Contact Logs", color: "var(--chart-contacts)" }] : []),
  ];
  const buckets = a.timeSeries.buckets;
  if (!series.length || !buckets.length) return <EmptyState message="No permitted activity timeline." />;
  const maximum = Math.max(1, ...buckets.flatMap((bucket) => series.map(({ key }) => bucket.values[key] ?? 0)));
  return <figure>
    <div className="mb-4 flex flex-wrap gap-4 text-xs font-medium">{series.map((s) => <span key={s.key} className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}</span>)}</div>
    <svg role="img" aria-label={`Recorded activity by ${a.range.bucketSize}; exact values in the data table below`} viewBox="0 0 720 190" className="h-48 w-full">
      <path className="stroke-slate-300 dark:stroke-slate-600" d="M 40 15 V 160 H 700" fill="none" />
      <text className="fill-slate-500 dark:fill-slate-400" x="5" y="22" fontSize="12">{maximum}</text><text className="fill-slate-500 dark:fill-slate-400" x="20" y="164" fontSize="12">0</text>
      {series.map((s) => {
        const points = buckets.map((b, index) => [40 + index / Math.max(1, buckets.length - 1) * 650, 160 - (b.values[s.key] ?? 0) / maximum * 140]);
        return <g key={s.key}><polyline fill="none" stroke={s.color} strokeWidth="2.5" points={points.map((point) => point.join(",")).join(" ")} />{points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.5" fill={s.color} />)}</g>;
      })}
      <text className="fill-slate-500 dark:fill-slate-400" x="40" y="185" fontSize="11">{buckets[0].label}</text><text className="fill-slate-500 dark:fill-slate-400" x="690" y="185" textAnchor="end" fontSize="11">{buckets[buckets.length - 1].label}</text>
    </svg>
    <figcaption className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Counts per {a.range.bucketSize} bucket. First/last buckets may cover partial periods; a zero line means no recorded activity, not proof no work happened.</figcaption>
    <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-emerald-700 dark:text-emerald-300">View exact activity data</summary><div className="mt-3 max-h-80 overflow-auto"><table className="min-w-full text-left text-sm"><thead><tr><th className="py-2">Bucket start (UTC)</th>{series.map((s) => <th key={s.key} className="px-4 py-2 text-right">{s.label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{buckets.map((b) => <tr key={b.start}><th className="py-2 font-normal" scope="row">{b.label}</th>{series.map((s) => <td key={s.key} className="px-4 py-2 text-right tabular-nums">{b.values[s.key] ?? 0}</td>)}</tr>)}</tbody></table></div></details>
  </figure>;
}

export function ExperimentWorksheet() {
  const [audience, setAudience] = useState("");
  const [channel, setChannel] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [measure, setMeasure] = useState("");
  const [owner, setOwner] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  return <AnalyticsSection title="Prepare a small marketing experiment" description="An unsaved working draft for discussion. It stays in this view only and resets when you leave this tab or reload. Nothing is sent, approved, or added to Tasks.">
    <div className="grid gap-4 sm:grid-cols-2">
      <DraftField label="Target audience" placeholder="e.g. Verified contactable lodges in a chosen Area" value={audience} onChange={setAudience} />
      <DraftField label="Channel / message variant" placeholder="Which channel and what changes?" value={channel} onChange={setChannel} />
      <DraftField label="Hypothesis" placeholder="What do you expect to improve, and why?" value={hypothesis} onChange={setHypothesis} />
      <DraftField label="Success measure & comparison" placeholder="Define response, denominator, baseline and review window" value={measure} onChange={setMeasure} />
      <DraftField label="Responsible person" placeholder="Who will own the approved experiment?" value={owner} onChange={setOwner} />
      <label><span className="text-sm font-medium">Review date</span><input type="date" className={inputClassName} value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} /></label>
    </div>
    <div className="mt-5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 p-5">
      <h3 className="font-semibold text-emerald-950 dark:text-emerald-200">Controller review brief · draft only</h3>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-emerald-950 dark:text-emerald-200">{audience || "Audience to define"} · {channel || "Channel to define"}</p>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6">Hypothesis: {hypothesis || "Not defined"}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6">Measure: {measure || "Not defined"}</p>
      <p className="mt-2 text-sm">Owner: {owner || "Unassigned"} · Review: {reviewDate || "Not scheduled"}</p>
      <p className="mt-4 text-xs leading-5 text-emerald-900 dark:text-emerald-200">Before execution: verify audience consent / opt-outs, sales capacity, approved claims, costs, comparison design and stop conditions. The controller approval workflow will be a separate feature.</p>
    </div>
  </AnalyticsSection>;
}
function DraftField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) { return <label><span className="text-sm font-medium">{label}</span><input className={inputClassName} maxLength={500} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>; }
function estimate(value: number | null) { return value === null ? "Unknown — enter an assumption" : `≈ ${value.toLocaleString(undefined, { maximumFractionDigits: 1 })}`; }

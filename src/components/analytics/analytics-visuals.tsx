import type { ReactNode } from "react";

import type { CountBreakdown } from "@/server/analytics/analytics-types";

export function MetricCard({
  label,
  value,
  description,
}: {
  label: string;
  value: number;
  description: string;
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
        {value.toLocaleString()}
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{description}</p>
    </article>
  );
}

export function AnalyticsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
      <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-600">
        {description}
      </p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function BreakdownChart({
  items,
  emptyMessage,
  valueSuffix = "",
}: {
  items: readonly CountBreakdown[];
  emptyMessage: string;
  valueSuffix?: string;
}) {
  const visible = items.filter(({ count }) => count > 0);
  if (visible.length === 0) return <EmptyState message={emptyMessage} />;
  const maximum = Math.max(...visible.map(({ count }) => count), 1);
  return (
    <ul aria-label="Chart data" className="space-y-3">
      {visible.map((item) => (
        <li key={item.key}>
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="font-medium text-slate-800">{item.label}</span>
            <span className="tabular-nums text-slate-600">
              {item.count.toLocaleString()}{valueSuffix}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              aria-hidden="true"
              className="h-full rounded-full bg-emerald-600"
              style={{ width: `${(item.count / maximum) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center text-sm text-slate-600">
      {message}
    </div>
  );
}

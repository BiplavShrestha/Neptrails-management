import type { ReactNode } from "react";
import Link from "next/link";

import type { CountBreakdown } from "@/server/analytics/analytics-types";

export function MetricCard({
  label,
  value,
  description,
  href,
}: {
  label: string;
  value: number;
  description: string;
  href?: string;
}) {
  const className = "rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm";
  const content = (
    <>
      <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-100">
        {value.toLocaleString()}
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{description}</p>
    </>
  );

  if (!href) return <article className={className}>{content}</article>;

  return (
    <Link
      className={`${className} block transition hover:-translate-y-0.5 hover:border-emerald-300 dark:hover:border-emerald-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900`}
      href={href}
    >
      {content}
      <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
        View list <span aria-hidden="true">→</span>
      </span>
    </Link>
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
    <section className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">{title}</h2>
      <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-600 dark:text-slate-400">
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
            <span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span>
            <span className="tabular-nums text-slate-600 dark:text-slate-400">
              {item.count.toLocaleString()}{valueSuffix}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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
    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 px-5 py-8 text-center text-sm text-slate-600 dark:text-slate-400">
      {message}
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";

type PageContainerProps = {
  children: ReactNode;
  className?: string;
};

export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <main
      className={`mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 ${className ?? ""}`}
    >
      {children}
    </main>
  );
}

type PageHeaderProps = {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
};

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 pb-6 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">
            {eyebrow}
          </p>
        ) : null}
        <h1 className={`${eyebrow ? "mt-2" : ""} text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-100 sm:text-3xl`}>
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400 sm:text-base">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>
      ) : null}
    </header>
  );
}

type PlaceholderStateProps = {
  title: string;
  description: string;
  children?: ReactNode;
};

export function PlaceholderState({
  title,
  description,
  children,
}: PlaceholderStateProps) {
  return (
    <section className="mt-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-6 py-12 text-center shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">
        Planned workspace
      </p>
      <h2 className="mt-3 text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-100">
        {title}
      </h2>
      <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
        {description}
      </p>
      {children ? (
        <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>
      ) : null}
    </section>
  );
}

type UnauthorizedStateProps = {
  title?: string;
  description?: string;
};

export function UnauthorizedState({
  title = "You do not have access to this page",
  description = "Your active Roles do not grant the permission required to view this area.",
}: UnauthorizedStateProps) {
  return (
    <section
      aria-labelledby="unauthorized-title"
      className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 px-6 py-10 shadow-sm"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-800 dark:text-amber-300">
        Access restricted
      </p>
      <h1
        className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-100"
        id="unauthorized-title"
      >
        {title}
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-700 dark:text-slate-300">
        {description}
      </p>
      <Link
        className="mt-6 inline-flex rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 shadow-sm transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        href="/app"
      >
        Return to Dashboard
      </Link>
    </section>
  );
}

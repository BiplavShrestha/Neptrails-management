import { PageContainer } from "./page-primitives";

type LoadingSkeletonProps = {
  label: string;
  rows?: number;
  className?: string;
};

export function LoadingSkeleton({ label, rows = 4, className = "" }: LoadingSkeletonProps) {
  return (
    <div className={`space-y-4 ${className}`} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
        {Array.from({ length: rows }, (_, index) => (
          <div className="flex gap-4" key={index}>
            <div className="h-5 w-1/4 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-1/5 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageLoadingSkeleton({ label = "Loading page…" }: { label?: string }) {
  return (
    <PageContainer>
      <div className="space-y-7" role="status" aria-live="polite">
        <span className="sr-only">{label}</span>
        <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
          <div className="h-4 w-24 rounded bg-emerald-100 dark:bg-emerald-950" />
          <div className="h-8 w-64 max-w-full rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-96 max-w-full rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-36 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          <div className="h-64 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </div>
    </PageContainer>
  );
}

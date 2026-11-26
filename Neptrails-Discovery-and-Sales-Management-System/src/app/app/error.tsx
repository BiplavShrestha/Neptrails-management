"use client";

import Link from "next/link";

import { PageContainer } from "@/components/app-shell/page-primitives";

export default function Error({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <PageContainer>
      <section aria-labelledby="workspace-error-title" className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900 dark:bg-slate-900 sm:p-8">
        <h1 className="text-2xl font-semibold text-slate-950 dark:text-slate-100" id="workspace-error-title">This workspace could not load</h1>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400" role="alert">Your request did not finish. Try opening this page again.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2" onClick={retry} type="button">Try again</button>
          <Link className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 dark:border-slate-600 dark:text-slate-200" href="/app">Go to Dashboard</Link>
        </div>
      </section>
    </PageContainer>
  );
}

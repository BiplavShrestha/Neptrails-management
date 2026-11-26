import Link from "next/link";

import { PageContainer } from "@/components/app-shell/page-primitives";

export default function NotFound() {
  return (
    <PageContainer>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">404 · Page not found</p>
        <h1 className="mt-3 text-2xl font-semibold text-slate-950 dark:text-slate-100">We could not find that page</h1>
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Check the address, or return to the Dashboard.</p>
        <Link className="mt-6 inline-flex rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2" href="/app">Go to Dashboard</Link>
      </section>
    </PageContainer>
  );
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { prisma } from "@/lib/db/prisma";
import { ACTIVE_DISCOVERY_WHERE } from "@/lib/discovery-workflow";
import { resolveDashboardPeriod } from "@/server/analytics/dashboard-period";
import { requireAppSection } from "@/server/auth/page-access";

const PAGE_SIZE = 25;

export default async function ContactActivityPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; page?: string; view?: string }> }) {
  const actor = await requireAppSection("dashboard");
  if (!actor.permissions.includes("DISCOVERY_VIEW") || !actor.permissions.includes("CONTACT_VIEW")) redirect("/app/unauthorized");
  const query = await searchParams;
  let period;
  try { period = resolveDashboardPeriod({ preset: "custom", from: query.from, to: query.to }); }
  catch { notFound(); }
  const page = Number(query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) notFound();
  if (query.view && query.view !== "discoveries") notFound();
  const where = { discovery: ACTIVE_DISCOVERY_WHERE, contactedAt: { gte: period.from, lt: period.toExclusive } };
  if (query.view === "discoveries") {
    const discoveryWhere = { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: { contactedAt: { gte: period.from, lt: period.toExclusive } } } };
    const [total, discoveries] = await Promise.all([
      prisma.discovery.count({ where: discoveryWhere }),
      prisma.discovery.findMany({ where: discoveryWhere, orderBy: [{ propertyName: "asc" }, { id: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
        select: { id: true, fid: true, propertyName: true, name: true, status: true },
      }),
    ]);
    const base = `/app/dashboard/contact-activity?from=${period.fromDate}&to=${period.toDate}&view=discoveries`;
    return <PageContainer><PageHeader eyebrow="Dashboard drill-down" title="Discoveries contacted" description={`${period.fromDate} to ${period.toDate} in Nepal time · ${total.toLocaleString()} distinct Discoveries`} actions={<Link className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold dark:border-slate-600" href="/app">Back to dashboard</Link>} /><div className="mt-8 space-y-2">{discoveries.map((discovery) => <Link className="block rounded-xl border border-slate-200 bg-white p-4 font-semibold text-emerald-700 dark:border-slate-800 dark:bg-slate-900 dark:text-emerald-300" href={`/app/discoveries/${discovery.id}`} key={discovery.id}>{discovery.propertyName || discovery.name || `Discovery #${discovery.fid}`} <span className="ml-2 text-xs font-normal text-slate-500">{discovery.status}</span></Link>)}{discoveries.length === 0 ? <p className="text-sm text-slate-600">No Discoveries contacted in this period.</p> : null}</div><nav aria-label="Discovery pages" className="mt-5 flex gap-3 text-sm">{page > 1 ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page - 1}`}>Previous</Link> : null}{page * PAGE_SIZE < total ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page + 1}`}>Next</Link> : null}</nav></PageContainer>;
  }
  const [total, rows] = await Promise.all([
    prisma.contactLog.count({ where }),
    prisma.contactLog.findMany({
      where, orderBy: [{ contactedAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: { id: true, contactedAt: true, contactMode: true, attemptState: true, outcome: true,
        discovery: { select: { id: true, fid: true, propertyName: true, name: true } },
        createdBy: { select: { name: true } },
      },
    }),
  ]);
  const base = `/app/dashboard/contact-activity?from=${period.fromDate}&to=${period.toDate}`;
  return <PageContainer><PageHeader eyebrow="Dashboard drill-down" title="Contact activity" description={`${period.fromDate} to ${period.toDate} in Nepal time · ${total.toLocaleString()} Contact Logs`} actions={<Link className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold dark:border-slate-600" href="/app">Back to dashboard</Link>} />
    <div className="mt-8 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><table className="min-w-full text-left text-sm"><thead><tr className="border-b border-slate-200 dark:border-slate-800"><th className="p-3">Contacted</th><th className="p-3">Discovery</th><th className="p-3">Mode</th><th className="p-3">Attempt State</th><th className="p-3">Feedback</th><th className="p-3">Recorded by</th></tr></thead><tbody>{rows.map((row) => <tr className="border-b border-slate-100 dark:border-slate-800" key={row.id}><td className="p-3 whitespace-nowrap">{new Intl.DateTimeFormat("en-NP", { timeZone: "Asia/Kathmandu", dateStyle: "medium", timeStyle: "short" }).format(row.contactedAt)}</td><td className="p-3"><Link className="font-semibold text-emerald-700 dark:text-emerald-300" href={`/app/discoveries/${row.discovery.id}`}>{row.discovery.propertyName || row.discovery.name || `Discovery #${row.discovery.fid}`}</Link></td><td className="p-3">{row.contactMode}</td><td className="p-3">{row.attemptState || "—"}</td><td className="p-3">{row.outcome || "—"}</td><td className="p-3">{row.createdBy?.name || "Unknown"}</td></tr>)}</tbody></table>{rows.length === 0 ? <p className="py-6 text-sm text-slate-600 dark:text-slate-400">No Contact Logs in this period.</p> : null}</div>
    <nav aria-label="Contact activity pages" className="mt-5 flex gap-3 text-sm">{page > 1 ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page - 1}`}>Previous</Link> : null}{page * PAGE_SIZE < total ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page + 1}`}>Next</Link> : null}</nav>
  </PageContainer>;
}

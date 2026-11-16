import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DiscoveryTaskStatus } from "@prisma/client";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { prisma } from "@/lib/db/prisma";
import { ACTIVE_DISCOVERY_WHERE } from "@/lib/discovery-workflow";
import { requireAppSection } from "@/server/auth/page-access";

const PAGE_SIZE = 25;

export default async function TaskStatusPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const actor = await requireAppSection("dashboard");
  if (!actor.permissions.includes("DISCOVERY_VIEW") || !actor.permissions.includes("TASK_VIEW")) redirect("/app/unauthorized");
  const query = await searchParams;
  if (query.status !== DiscoveryTaskStatus.COMPLETED && query.status !== DiscoveryTaskStatus.CANCELLED) notFound();
  const page = Number(query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) notFound();
  const status = query.status;
  const where = { status, deletedAt: null, discovery: ACTIVE_DISCOVERY_WHERE };
  const [total, rows] = await Promise.all([
    prisma.discoveryTask.count({ where }),
    prisma.discoveryTask.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: { id: true, title: true, completedAt: true, assignedTo: { select: { name: true } },
        discovery: { select: { id: true, fid: true, propertyName: true, name: true } },
      },
    }),
  ]);
  const base = `/app/dashboard/task-status?status=${status}`;
  return <PageContainer><PageHeader eyebrow="Dashboard drill-down" title={`${status === "COMPLETED" ? "Completed" : "Cancelled"} Tasks`} description={`${total.toLocaleString()} current Tasks under active Discoveries`} actions={<Link className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold dark:border-slate-600" href="/app">Back to dashboard</Link>} /><div className="mt-8 space-y-2">{rows.map((task) => <article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" key={task.id}><p className="font-semibold">{task.title}</p><p className="mt-1 text-sm text-slate-600 dark:text-slate-400"><Link className="text-emerald-700 underline dark:text-emerald-300" href={`/app/discoveries/${task.discovery.id}`}>{task.discovery.propertyName || task.discovery.name || `Discovery #${task.discovery.fid}`}</Link> · {task.assignedTo?.name || "Unassigned"}{task.completedAt ? ` · Completed ${new Intl.DateTimeFormat("en-NP", { timeZone: "Asia/Kathmandu", dateStyle: "medium" }).format(task.completedAt)}` : ""}</p></article>)}{rows.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">No Tasks in this state.</p> : null}</div><nav aria-label="Task pages" className="mt-5 flex gap-3 text-sm">{page > 1 ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page - 1}`}>Previous</Link> : null}{page * PAGE_SIZE < total ? <Link className="rounded-lg border px-3 py-2" href={`${base}&page=${page + 1}`}>Next</Link> : null}</nav></PageContainer>;
}

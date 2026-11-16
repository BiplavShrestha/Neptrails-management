import Link from "next/link";

import {
  PageContainer,
  PageHeader,
} from "@/components/app-shell/page-primitives";
import type {
  DashboardDrilldownData,
  DashboardDrilldownKey,
} from "@/server/analytics/dashboard-drilldown";
import { formatWorkflowStatus } from "@/lib/discovery-workflow";

export function DashboardDrilldown({
  data,
  metric,
}: {
  data: DashboardDrilldownData;
  metric: DashboardDrilldownKey;
}) {
  const rangeStart = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const rangeEnd = Math.min(data.page * data.pageSize, data.total);

  return (
    <PageContainer>
      <PageHeader
        actions={
          <Link
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
            href="/app"
          >
            Back to Dashboard
          </Link>
        }
        description={data.description}
        eyebrow="Dashboard detail"
        title={data.title}
      />

      <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Showing <span className="font-semibold text-slate-900 dark:text-slate-100">{rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()}</span> of <span className="font-semibold text-slate-900 dark:text-slate-100">{data.total.toLocaleString()}</span> matching {data.kind === "discoveries" ? "Discoveries" : data.kind === "tasks" ? "Tasks" : "Contact Attempts"}.
          </p>
        </div>

        {data.kind === "discoveries" ? (
          <DiscoveryTable records={data.records} />
        ) : data.kind === "tasks" ? (
          <TaskTable records={data.records} />
        ) : (
          <ContactAttemptTable records={data.records} />
        )}

        {data.total === 0 ? (
          <div className="px-6 py-14 text-center">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">No matching records</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">There are currently no records in this dashboard group.</p>
          </div>
        ) : null}

        {data.totalPages > 1 ? (
          <nav
            aria-label={`${data.title} pages`}
            className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 px-5 py-4 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-slate-600 dark:text-slate-400">
              Page {data.page.toLocaleString()} of {data.totalPages.toLocaleString()}
            </p>
            <div className="flex gap-2">
              {data.page > 1 ? (
                <PageLink href={`/app/dashboard/${metric}?page=${data.page - 1}`}>
                  Previous
                </PageLink>
              ) : null}
              {data.page < data.totalPages ? (
                <PageLink href={`/app/dashboard/${metric}?page=${data.page + 1}`}>
                  Next
                </PageLink>
              ) : null}
            </div>
          </nav>
        ) : null}
      </section>
    </PageContainer>
  );
}

function DiscoveryTable({
  records,
}: {
  records: Extract<DashboardDrilldownData, { kind: "discoveries" }>['records'];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
        <thead className="bg-slate-50 dark:bg-slate-950 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          <tr>
            <th className="px-4 py-3">FID</th>
            <th className="px-4 py-3">Property Name</th>
            <th className="px-4 py-3">Detail</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Area</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3"><span className="sr-only">Open record</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {records.map((record) => (
            <tr key={record.id}>
              <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{record.fid}</td>
              <td className="min-w-48 px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{record.propertyName ?? "—"}</td>
              <td className="min-w-48 px-4 py-3 text-slate-600 dark:text-slate-400">{record.detail ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{record.typeName ?? "Unassigned"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{record.areaName ?? "Unassigned"}</td>
              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{formatWorkflowStatus(record.status)}{record.status === "REJECTED" ? <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{record.rejectedFromStatus ? `Rejected after ${formatWorkflowStatus(record.rejectedFromStatus)}` : "Previous phase unavailable"}</span> : null}</td>
              <td className="whitespace-nowrap px-4 py-3">
                <Link
                  className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  href={`/app/discoveries/${record.id}`}
                >
                  Open
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskTable({
  records,
}: {
  records: Extract<DashboardDrilldownData, { kind: "tasks" }>['records'];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
        <thead className="bg-slate-50 dark:bg-slate-950 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          <tr>
            <th className="px-4 py-3">Discovery</th>
            <th className="px-4 py-3">Task</th>
            <th className="px-4 py-3">Assignee</th>
            <th className="px-4 py-3">Due</th>
            <th className="px-4 py-3">State</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {records.map((record) => (
            <tr key={record.id}>
              <td className="min-w-48 px-4 py-3">
                <Link
                  className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  href={`/app/discoveries/${record.discovery.id}`}
                >
                  {record.discovery.propertyName ?? `FID ${record.discovery.fid}`}
                </Link>
                {record.discovery.detail ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{record.discovery.detail}</p>
                ) : null}
              </td>
              <td className="min-w-48 px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{record.title}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{record.assignedToName ?? "Unassigned"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{record.dueAt ? formatDateTime(record.dueAt) : "—"}</td>
              <td className={`whitespace-nowrap px-4 py-3 font-medium ${record.isOverdue ? "text-red-700 dark:text-red-300" : "text-slate-700 dark:text-slate-300"}`}>
                {record.isOverdue ? "Overdue" : "Pending"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContactAttemptTable({
  records,
}: {
  records: Extract<DashboardDrilldownData, { kind: "contactAttempts" }>['records'];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
        <caption className="sr-only">Filtered contact attempts</caption>
        <thead className="bg-slate-50 dark:bg-slate-950 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          <tr>
            <th className="px-4 py-3">Discovery</th>
            <th className="px-4 py-3">Phone</th>
            <th className="px-4 py-3">Attempt State</th>
            <th className="px-4 py-3">Feedback</th>
            <th className="px-4 py-3">Contacted By</th>
            <th className="px-4 py-3">Date/Time</th>
            <th className="px-4 py-3">Remarks</th>
            <th className="px-4 py-3"><span className="sr-only">Open discovery</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {records.map((record) => (
            <tr key={record.id}>
              <td className="min-w-48 px-4 py-3">
                <Link
                  className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  href={`/app/discoveries/${record.discovery.id}`}
                >
                  {record.discovery.propertyName ?? `FID ${record.discovery.fid}`}
                </Link>
                {record.discovery.detail ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{record.discovery.detail}</p>
                ) : null}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">{record.contactNumber ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">{record.attemptState ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">{record.outcome ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{record.contactedByName ?? "Unknown"}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400"><time dateTime={record.contactedAt}>{formatDateTime(record.contactedAt)}</time></td>
              <td className="min-w-56 px-4 py-3 text-slate-600 dark:text-slate-400">{record.remarks ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-3">
                <Link
                  className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  href={`/app/discoveries/${record.discovery.id}`}
                >
                  Open discovery
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PageLink({ href, children }: { href: string; children: string }) {
  return (
    <Link
      className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      href={href}
    >
      {children}
    </Link>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

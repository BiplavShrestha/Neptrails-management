import Link from "next/link";

import {
  PageContainer,
  PageHeader,
} from "@/components/app-shell/page-primitives";
import type { DashboardData } from "@/server/analytics/analytics-types";

import {
  AnalyticsSection,
  BreakdownChart,
  EmptyState,
  MetricCard,
} from "./analytics-visuals";

export function OperationalDashboard({ data }: { data: DashboardData }) {
  const cards: Array<{ key: string; label: string; value: number; description: string; href?: string }> = data.discoverySummary
    ? [
        {
          key: "active",
          label: "Active Discoveries",
          value: data.discoverySummary.activeDiscoveries,
          description: "Non-deleted records in the four-state workflow; pending reviews and excluded records are not counted.",
          href: "/app/dashboard/active",
        },
        ...(data.discoverySummary.everContacted === null
          ? []
          : [
              {
                key: "contacted",
                label: "Ever Contacted",
                value: data.discoverySummary.everContacted,
                description: "Active Discoveries with at least one Contact Log.",
                href: "/app/dashboard/contacted",
              },
            ]),
        { key: "discovery", label: "Discovery", value: data.discoverySummary.discovery, description: "Initial Discovery state.", href: "/app/dashboard/discovery" },
        { key: "verificationContact", label: "Verification & Contact", value: data.discoverySummary.verificationContact, description: "Phase 1 workflow records.", href: "/app/dashboard/verificationContact" },
        { key: "ownershipClaim", label: "Ownership Claim", value: data.discoverySummary.ownershipClaim, description: "Phase 2; ownership approval is recorded separately.", href: "/app/dashboard/ownershipClaim" },
        { key: "makingBookable", label: "Making Bookable", value: data.discoverySummary.makingBookable, description: "Phase 3; bookability is confirmed separately.", href: "/app/dashboard/makingBookable" },
        { key: "rejected", label: "Rejected", value: data.discoverySummary.rejected, description: "Excluded from active totals. Open to see each record’s phase before rejection.", href: "/app/dashboard/rejected" },
      ]
    : [];
  if (data.taskSummary) {
    cards.push(
      {
        key: "pendingTasks",
        label: "Pending Tasks",
        value: data.taskSummary.pending,
        description: "Active, non-deleted Tasks currently pending.",
        href: "/app/dashboard/pendingTasks",
      },
      {
        key: "overdueTasks",
        label: "Overdue Tasks",
        value: data.taskSummary.overdue,
        description: "Pending Tasks with dueAt before server current time.",
        href: "/app/dashboard/overdueTasks",
      },
    );
  }
  if (data.contactSummary) {
    cards.push(
      {
        key: "noAnswerAttempts",
        label: "No Answer Attempts",
        value: data.contactSummary.noAnswerAttempts,
        description: `${data.contactSummary.noAnswerNumbers.toLocaleString()} unique tracked number${data.contactSummary.noAnswerNumbers === 1 ? "" : "s"} among latest matching contacts. Each active Discovery contributes its latest Contact Log.`,
        href: "/app/dashboard/noAnswerAttempts",
      },
      {
        key: "wrongNumberAttempts",
        label: "Wrong Number Attempts",
        value: data.contactSummary.wrongNumberAttempts,
        description: `${data.contactSummary.wrongNumberNumbers.toLocaleString()} unique tracked number${data.contactSummary.wrongNumberNumbers === 1 ? "" : "s"} among latest matching contacts. Each active Discovery contributes its latest Contact Log.`,
        href: "/app/dashboard/wrongNumberAttempts",
      },
    );
  }

  return (
    <PageContainer>
      <PageHeader
        actions={
          data.discoverySummary ? (
            <Link
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-950"
              href="/app/discoveries"
            >
              View Discoveries
            </Link>
          ) : null
        }
        description="Current operational state from this standalone system. Every value is calculated from live records."
        eyebrow="Workspace"
        title="Dashboard"
      />

      {cards.length ? (
        <section aria-label="Operational summary" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ key, ...card }) => (
            <MetricCard
              key={key}
              {...card}
            />
          ))}
        </section>
      ) : (
        <div className="mt-8"><EmptyState message="No operational dashboard sections are available for your current permissions." /></div>
      )}

      {data.discoverySummary?.workflowSnapshot ? (
        <AnalyticsSection
          description="Current active Discovery statuses. This is a snapshot, not a historical conversion funnel. Percentages use Active Discoveries as the denominator."
          title="Workflow snapshot"
        >
          <BreakdownChart
            emptyMessage="No Discovery data yet."
            items={data.discoverySummary.workflowSnapshot.map((item) => ({
              ...item,
              label: `${item.label} · ${item.shareOfActive}% of active`,
            }))}
          />
        </AnalyticsSection>
      ) : null}

      {data.taskSummary ? (
        <AnalyticsSection
          description="Pending Tasks with a due date, ordered by overdue and nearest due date. Deleted Tasks and Tasks under deleted Discoveries are excluded."
          title="Upcoming follow-ups"
        >
          {data.taskSummary.upcoming.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400"><tr><th className="py-3 pr-4">Discovery</th><th className="px-4 py-3">Task</th><th className="px-4 py-3">Assignee</th><th className="px-4 py-3">Due</th><th className="pl-4 py-3">State</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.taskSummary.upcoming.map((task) => <tr key={task.id}><td className="py-3 pr-4"><Link className="font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200" href={`/app/discoveries/${task.discoveryId}`}>{task.discoveryLabel}</Link></td><td className="px-4 py-3 text-slate-800 dark:text-slate-200">{task.title}</td><td className="px-4 py-3 text-slate-600 dark:text-slate-400">{task.assignedTo?.name ?? "Unassigned"}</td><td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{formatDateTime(task.dueAt)}</td><td className="pl-4 py-3 font-medium text-slate-800 dark:text-slate-200">{task.isOverdue ? "Overdue" : "Upcoming"}</td></tr>)}
                </tbody>
              </table>
            </div>
          ) : <EmptyState message="No pending Tasks with due dates." />}
        </AnalyticsSection>
      ) : null}

      {data.recentActivity ? (
        <AnalyticsSection
          description="Concise operational events from domains you are allowed to view. Internal Note content and raw Audit metadata are never included."
          title="Recent activity"
        >
          {data.recentActivity.length ? (
            <ol className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentActivity.map((activity) => <li className="flex flex-col gap-1 py-3 first:pt-0 sm:flex-row sm:items-start sm:justify-between" key={activity.id}><div><Link className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-800 dark:hover:text-emerald-300" href={`/app/discoveries/${activity.discoveryId}`}>{activity.title}</Link><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{activity.detail}</p></div><time className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400" dateTime={activity.occurredAt}>{formatDateTime(activity.occurredAt)}</time></li>)}
            </ol>
          ) : <EmptyState message="No recent operational activity." />}
        </AnalyticsSection>
      ) : null}
    </PageContainer>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

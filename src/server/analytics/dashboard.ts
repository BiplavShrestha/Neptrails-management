import {
  DiscoveryStatus,
  DiscoveryTaskStatus,
  type PrismaClient,
} from "@prisma/client";

import { assertPasswordChangeState } from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";

import type {
  DashboardActivity,
  DashboardData,
  StatusBreakdown,
} from "./analytics-types";
import { calculatePercentage } from "./operational-analytics";

const RECENT_LIMIT_PER_DOMAIN = 4;
const RECENT_LIMIT = 10;
const UPCOMING_LIMIT = 8;

export async function getDashboardData(
  client: PrismaClient,
  actor: AuthUser,
  now = new Date(),
): Promise<DashboardData> {
  assertPasswordChangeState(actor);
  const canViewDiscoveries = actor.permissions.includes("DISCOVERY_VIEW");
  const canViewContacts =
    canViewDiscoveries && actor.permissions.includes("CONTACT_VIEW");
  const canViewTasks =
    canViewDiscoveries && actor.permissions.includes("TASK_VIEW");
  const canViewClaims =
    canViewDiscoveries && actor.permissions.includes("CLAIM_VIEW");
  const canViewAnalytics = actor.permissions.includes("ANALYTICS_VIEW");

  const discoveryPromise = canViewDiscoveries
    ? loadDiscoverySummary(client, canViewContacts, canViewAnalytics)
    : Promise.resolve(null);
  const taskPromise = canViewTasks
    ? loadTaskSummary(client, now)
    : Promise.resolve(null);
  const activityPromise = canViewAnalytics
    ? loadRecentActivity(client, {
        discoveries: canViewDiscoveries,
        contacts: canViewContacts,
        tasks: canViewTasks,
        claims: canViewClaims,
      })
    : Promise.resolve(null);
  const [discoverySummary, taskSummary, recentActivity] = await Promise.all([
    discoveryPromise,
    taskPromise,
    activityPromise,
  ]);
  return {
    generatedAt: now.toISOString(),
    discoverySummary,
    taskSummary,
    recentActivity,
  };
}

async function loadDiscoverySummary(
  client: PrismaClient,
  includeContacts: boolean,
  includeWorkflowSnapshot: boolean,
) {
  const [activeDiscoveries, statusGroups, everContacted] = await Promise.all([
    client.discovery.count({ where: { deletedAt: null } }),
    client.discovery.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    includeContacts
      ? client.discovery.count({
          where: { deletedAt: null, contactLogs: { some: {} } },
        })
      : null,
  ]);
  const statusCount = new Map(
    statusGroups.map(({ status, _count }) => [status, _count._all]),
  );
  const workflowStatuses = [
    DiscoveryStatus.DISCOVERED,
    DiscoveryStatus.INTERESTED,
    DiscoveryStatus.OWNERSHIP_TAKEN,
    DiscoveryStatus.LISTED,
    DiscoveryStatus.BOOKABLE,
  ];
  const workflowSnapshot: StatusBreakdown[] | null = includeWorkflowSnapshot
    ? workflowStatuses.map((status) => ({
        key: status,
        label: formatStatus(status),
        status,
        count: statusCount.get(status) ?? 0,
        shareOfActive: calculatePercentage(
          statusCount.get(status) ?? 0,
          activeDiscoveries,
        ),
      }))
    : null;
  return {
    activeDiscoveries,
    everContacted,
    interested: statusCount.get(DiscoveryStatus.INTERESTED) ?? 0,
    ownershipTaken: statusCount.get(DiscoveryStatus.OWNERSHIP_TAKEN) ?? 0,
    listed: statusCount.get(DiscoveryStatus.LISTED) ?? 0,
    bookable: statusCount.get(DiscoveryStatus.BOOKABLE) ?? 0,
    workflowSnapshot,
  };
}

async function loadTaskSummary(client: PrismaClient, now: Date) {
  const activeTask = {
    deletedAt: null,
    discovery: { deletedAt: null },
  } as const;
  const [pending, overdue, upcoming] = await Promise.all([
    client.discoveryTask.count({
      where: { ...activeTask, status: DiscoveryTaskStatus.PENDING },
    }),
    client.discoveryTask.count({
      where: {
        ...activeTask,
        status: DiscoveryTaskStatus.PENDING,
        dueAt: { lt: now },
      },
    }),
    client.discoveryTask.findMany({
      where: {
        ...activeTask,
        status: DiscoveryTaskStatus.PENDING,
        dueAt: { not: null },
      },
      select: {
        id: true,
        discoveryId: true,
        title: true,
        dueAt: true,
        status: true,
        assignedTo: { select: { id: true, name: true } },
        discovery: {
          select: { propertyName: true, name: true, finalpointFid: true },
        },
      },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      take: UPCOMING_LIMIT,
    }),
  ]);
  return {
    pending,
    overdue,
    upcoming: upcoming.flatMap((task) =>
      task.dueAt
        ? [
            {
              id: task.id,
              discoveryId: task.discoveryId,
              discoveryLabel: discoveryLabel(task.discovery),
              title: task.title,
              assignedTo: task.assignedTo,
              dueAt: task.dueAt.toISOString(),
              status: task.status,
              isOverdue: task.dueAt < now,
            },
          ]
        : [],
    ),
  };
}

async function loadRecentActivity(
  client: PrismaClient,
  access: {
    discoveries: boolean;
    contacts: boolean;
    tasks: boolean;
    claims: boolean;
  },
) {
  const queries: Array<Promise<DashboardActivity[]>> = [];
  if (access.discoveries) {
    queries.push(
      client.discovery
        .findMany({
          where: { deletedAt: null },
          select: {
            id: true,
            propertyName: true,
            name: true,
            finalpointFid: true,
            status: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: RECENT_LIMIT_PER_DOMAIN,
        })
        .then((rows) =>
          rows.map((row) => ({
            id: `discovery:${row.id}`,
            kind: "DISCOVERY_CREATED" as const,
            occurredAt: row.createdAt.toISOString(),
            title: "Discovery created",
            detail: `${discoveryLabel(row)} · ${formatStatus(row.status)}`,
            discoveryId: row.id,
          })),
        ),
      client.discoveryStatusHistory
        .findMany({
          where: { discovery: { deletedAt: null } },
          select: {
            id: true,
            discoveryId: true,
            previousStatus: true,
            newStatus: true,
            changedAt: true,
            discovery: {
              select: { propertyName: true, name: true, finalpointFid: true },
            },
          },
          orderBy: [{ changedAt: "desc" }, { id: "desc" }],
          take: RECENT_LIMIT_PER_DOMAIN,
        })
        .then((rows) =>
          rows.map((row) => ({
            id: `status:${row.id}`,
            kind: "STATUS_CHANGED" as const,
            occurredAt: row.changedAt.toISOString(),
            title: "Status changed",
            detail: `${discoveryLabel(row.discovery)} · ${row.previousStatus ? `${formatStatus(row.previousStatus)} → ` : ""}${formatStatus(row.newStatus)}`,
            discoveryId: row.discoveryId,
          })),
        ),
    );
  }
  if (access.contacts) {
    queries.push(
      client.contactLog
        .findMany({
          where: { discovery: { deletedAt: null } },
          select: {
            id: true,
            discoveryId: true,
            contactedAt: true,
            contactMode: true,
            discovery: {
              select: { propertyName: true, name: true, finalpointFid: true },
            },
          },
          orderBy: [{ contactedAt: "desc" }, { id: "desc" }],
          take: RECENT_LIMIT_PER_DOMAIN,
        })
        .then((rows) =>
          rows.map((row) => ({
            id: `contact:${row.id}`,
            kind: "CONTACT_RECORDED" as const,
            occurredAt: row.contactedAt.toISOString(),
            title: "Contact recorded",
            detail: `${discoveryLabel(row.discovery)} · ${row.contactMode}`,
            discoveryId: row.discoveryId,
          })),
        ),
    );
  }
  if (access.tasks) {
    queries.push(
      client.discoveryTask
        .findMany({
          where: {
            deletedAt: null,
            discovery: { deletedAt: null },
            status: DiscoveryTaskStatus.COMPLETED,
            completedAt: { not: null },
          },
          select: {
            id: true,
            discoveryId: true,
            title: true,
            completedAt: true,
            discovery: {
              select: { propertyName: true, name: true, finalpointFid: true },
            },
          },
          orderBy: [{ completedAt: "desc" }, { id: "desc" }],
          take: RECENT_LIMIT_PER_DOMAIN,
        })
        .then((rows) =>
          rows.flatMap((row) =>
            row.completedAt
              ? [
                  {
                    id: `task:${row.id}`,
                    kind: "TASK_COMPLETED" as const,
                    occurredAt: row.completedAt.toISOString(),
                    title: "Task completed",
                    detail: `${discoveryLabel(row.discovery)} · ${row.title}`,
                    discoveryId: row.discoveryId,
                  },
                ]
              : [],
          ),
        ),
    );
  }
  if (access.claims) {
    queries.push(
      client.discoveryClaim
        .findMany({
          where: { discovery: { deletedAt: null } },
          select: {
            id: true,
            discoveryId: true,
            claimStatus: true,
            requestedAt: true,
            discovery: {
              select: { propertyName: true, name: true, finalpointFid: true },
            },
          },
          orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
          take: RECENT_LIMIT_PER_DOMAIN,
        })
        .then((rows) =>
          rows.map((row) => ({
            id: `claim:${row.id}`,
            kind: "CLAIM_REQUESTED" as const,
            occurredAt: row.requestedAt.toISOString(),
            title: "Ownership claim requested",
            detail: `${discoveryLabel(row.discovery)} · ${formatStatus(row.claimStatus)}`,
            discoveryId: row.discoveryId,
          })),
        ),
    );
  }
  return (await Promise.all(queries))
    .flat()
    .sort(
      (left, right) =>
        right.occurredAt.localeCompare(left.occurredAt) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, RECENT_LIMIT);
}

function discoveryLabel(value: {
  propertyName: string | null;
  name: string | null;
  finalpointFid: string | null;
}) {
  return value.propertyName || value.name || value.finalpointFid || "Unnamed Discovery";
}

function formatStatus(value: string) {
  if (value === "VERIFIED" || value === "PUBLISHED") {
    return `${value === "VERIFIED" ? "Verified" : "Published"} (legacy)`;
  }
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

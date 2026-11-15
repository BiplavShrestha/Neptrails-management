import { ACTIVE_DISCOVERY_STATUSES, ACTIVE_DISCOVERY_WHERE, CURRENT_DISCOVERY_WHERE, formatWorkflowStatus, isCurrentDiscoveryStatus } from "@/lib/discovery-workflow";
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
import {
  isCanonicalContactValue,
  NO_ANSWER_ATTEMPT_STATE,
  WRONG_NUMBER_OUTCOME,
} from "@/lib/contact-outcomes";

const RECENT_LIMIT_PER_DOMAIN = 4;
const RECENT_LIMIT = 10;
const UPCOMING_LIMIT = 8;

export async function getDashboardData(
  client: PrismaClient,
  actor: AuthUser,
  now = new Date(),
  options: { includeRecentActivity?: boolean; includeUpcoming?: boolean } = {},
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
    ? loadTaskSummary(client, now, options.includeUpcoming !== false)
    : Promise.resolve(null);
  const contactPromise = canViewContacts
    ? loadContactSummary(client)
    : Promise.resolve(null);
  const activityPromise = canViewAnalytics && options.includeRecentActivity !== false
    ? loadRecentActivity(client, {
        discoveries: canViewDiscoveries,
        contacts: canViewContacts,
        tasks: canViewTasks,
        claims: canViewClaims,
      })
    : Promise.resolve(null);
  const [discoverySummary, contactSummary, taskSummary, recentActivity] = await Promise.all([
    discoveryPromise,
    contactPromise,
    taskPromise,
    activityPromise,
  ]);
  return {
    generatedAt: now.toISOString(),
    discoverySummary,
    contactSummary,
    taskSummary,
    recentActivity,
  };
}

async function loadContactSummary(client: PrismaClient) {
  const rows = await client.contactLog.findMany({
    where: { discovery: ACTIVE_DISCOVERY_WHERE },
    distinct: ["discoveryId"],
    orderBy: [
      { discoveryId: "asc" },
      { contactedAt: "desc" },
      { createdAt: "desc" },
      { id: "asc" },
    ],
    select: {
      discoveryId: true,
      contactedAt: true,
      createdAt: true,
      id: true,
      attemptState: true,
      outcome: true,
      contactNumberKey: true,
    },
  });
  const noAnswer = rows.filter(({ attemptState }) =>
    isCanonicalContactValue(attemptState, NO_ANSWER_ATTEMPT_STATE),
  );
  const wrongNumber = rows.filter(({ outcome }) =>
    isCanonicalContactValue(outcome, WRONG_NUMBER_OUTCOME),
  );

  return {
    noAnswerAttempts: noAnswer.length,
    noAnswerNumbers: uniqueTrackedNumbers(noAnswer),
    wrongNumberAttempts: wrongNumber.length,
    wrongNumberNumbers: uniqueTrackedNumbers(wrongNumber),
  };
}

function uniqueTrackedNumbers(rows: Array<{ contactNumberKey: string | null }>) {
  return new Set(rows.flatMap(({ contactNumberKey }) => contactNumberKey ? [contactNumberKey] : [])).size;
}

async function loadDiscoverySummary(
  client: PrismaClient,
  includeContacts: boolean,
  includeWorkflowSnapshot: boolean,
) {
  const [activeDiscoveries, statusGroups, everContacted] = await Promise.all([
    client.discovery.count({ where: { ...ACTIVE_DISCOVERY_WHERE } }),
    client.discovery.groupBy({
      by: ["status"],
      where: { ...CURRENT_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
    includeContacts
      ? client.discovery.count({
          where: { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: {} } },
        })
      : null,
  ]);
  const statusCount = new Map(
    statusGroups.map(({ status, _count }) => [status, _count._all]),
  );
  const workflowStatuses = ACTIVE_DISCOVERY_STATUSES;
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
    discovery: statusCount.get(DiscoveryStatus.DISCOVERED) ?? 0,
    verificationContact: statusCount.get(DiscoveryStatus.VERIFICATION_CONTACT) ?? 0,
    ownershipClaim: statusCount.get(DiscoveryStatus.OWNERSHIP_CLAIM) ?? 0,
    makingBookable: statusCount.get(DiscoveryStatus.MAKING_BOOKABLE) ?? 0,
    rejected: statusCount.get(DiscoveryStatus.REJECTED) ?? 0,
    workflowSnapshot,
  };
}

async function loadTaskSummary(client: PrismaClient, now: Date, includeUpcoming: boolean) {
  const activeTask = {
    deletedAt: null,
    discovery: ACTIVE_DISCOVERY_WHERE,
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
    includeUpcoming ? client.discoveryTask.findMany({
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
    }) : Promise.resolve([]),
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
          where: { ...ACTIVE_DISCOVERY_WHERE },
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
          where: { discovery: ACTIVE_DISCOVERY_WHERE },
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
          where: { discovery: ACTIVE_DISCOVERY_WHERE },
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
            discovery: ACTIVE_DISCOVERY_WHERE,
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
          where: { discovery: ACTIVE_DISCOVERY_WHERE },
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
  if (isCurrentDiscoveryStatus(value)) return formatWorkflowStatus(value);
  if (value === "VERIFIED" || value === "PUBLISHED") {
    return `${value === "VERIFIED" ? "Verified" : "Published"} (legacy)`;
  }
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

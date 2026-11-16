import { ACTIVE_DISCOVERY_STATUSES, ACTIVE_DISCOVERY_WHERE, formatWorkflowStatus, isCurrentDiscoveryStatus } from "@/lib/discovery-workflow";
import {
  DiscoveryClaimStatus,
  DiscoveryTaskStatus,
  VerificationResult,
  type PrismaClient,
} from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";

import type {
  AnalyticsDateRange,
  CountBreakdown,
  OperationalAnalytics,
  TimeSeriesBucket,
  TimeSeriesName,
} from "./analytics-types";
import { serializeAnalyticsRange } from "./date-range";

const UNASSIGNED_KEY = "unassigned";
const UNKNOWN_KEY = "unknown";
const DAY_MS = 86_400_000;

type TimeSeriesEvent = {
  series: TimeSeriesName;
  occurredAt: Date;
};

export async function getOperationalAnalytics(
  client: PrismaClient,
  actor: AuthUser,
  range: AnalyticsDateRange,
  now = new Date(),
): Promise<OperationalAnalytics> {
  assertPasswordChangeState(actor);
  assertPermission(actor, "ANALYTICS_VIEW");

  const canViewDiscoveries = actor.permissions.includes("DISCOVERY_VIEW");
  const canViewContacts =
    canViewDiscoveries && actor.permissions.includes("CONTACT_VIEW");
  const canViewTasks =
    canViewDiscoveries && actor.permissions.includes("TASK_VIEW");
  const canViewClaims =
    canViewDiscoveries && actor.permissions.includes("CLAIM_VIEW");
  const canViewVerifications =
    canViewDiscoveries && actor.permissions.includes("VERIFICATION_VIEW");
  const canViewSources =
    canViewDiscoveries && actor.permissions.includes("SOURCE_VIEW");
  const eventRange = { gte: range.from, lt: range.toExclusive };
  const discoveryPromise = canViewDiscoveries
    ? loadDiscoveryAnalytics(client, eventRange, canViewContacts)
    : Promise.resolve(null);
  const contactsPromise = canViewContacts
    ? loadContactAnalytics(client, eventRange)
    : Promise.resolve(null);
  const tasksPromise = canViewTasks
    ? loadTaskAnalytics(client, eventRange, now)
    : Promise.resolve(null);
  const claimsPromise = canViewClaims
    ? loadClaimAnalytics(client, eventRange)
    : Promise.resolve(null);
  const verificationsPromise = canViewVerifications
    ? loadVerificationAnalytics(client, eventRange)
    : Promise.resolve(null);
  const sourcesPromise = canViewSources
    ? loadSourceAnalytics(client)
    : Promise.resolve(null);
  const eventsPromise = loadTimeSeriesEvents(client, eventRange, {
    discoveries: canViewDiscoveries,
    contacts: canViewContacts,
    tasks: canViewTasks,
    claims: canViewClaims,
  });

  const [discoveries, contacts, tasks, claims, verifications, sources, events] =
    await Promise.all([
      discoveryPromise,
      contactsPromise,
      tasksPromise,
      claimsPromise,
      verificationsPromise,
      sourcesPromise,
      eventsPromise,
    ]);

  const overview: OperationalAnalytics["overview"] = [];
  if (discoveries) {
    overview.push(
      {
        key: "activeDiscoveries",
        label: "Active Discoveries",
        value: discoveries.active,
        semantics: "current",
      },
      {
        key: "discoveriesCreated",
        label: "Discoveries Created",
        value: discoveries.createdInRange,
        semantics: "event",
      },
    );
    if (discoveries.everContacted !== null) {
      overview.push({
        key: "everContacted",
        label: "Ever Contacted",
        value: discoveries.everContacted,
        semantics: "historical",
      });
    }
  }
  if (contacts) {
    overview.push({
      key: "contactLogs",
      label: "Contact Logs",
      value: contacts.totalLogs,
      semantics: "event",
    });
  }
  if (tasks) {
    overview.push({
      key: "tasksCompleted",
      label: "Tasks Completed",
      value: tasks.completedInRange,
      semantics: "event",
    });
  }
  if (claims) {
    overview.push({
      key: "claimsRequested",
      label: "Claims Requested",
      value: claims.requestedInRange,
      semantics: "event",
    });
  }
  if (verifications) {
    overview.push({
      key: "verifications",
      label: "Verifications",
      value: verifications.totalInRange,
      semantics: "event",
    });
  }

  return {
    generatedAt: now.toISOString(),
    range: serializeAnalyticsRange(range),
    overview,
    discoveries,
    contacts,
    tasks,
    claims,
    verifications,
    sources,
    timeSeries: buildTimeSeries(range, events),
  };
}

async function loadDiscoveryAnalytics(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
  includeContactMetrics: boolean,
) {
  const [
    active,
    createdInRange,
    everContacted,
    statusGroups,
    typeGroups,
    areaGroups,
    transitionCount,
    transitionGroups,
    transitionPairGroups,
  ] = await Promise.all([
    client.discovery.count({ where: { ...ACTIVE_DISCOVERY_WHERE } }),
    client.discovery.count({
      where: { ...ACTIVE_DISCOVERY_WHERE, createdAt: eventRange },
    }),
    includeContactMetrics
      ? client.discovery.count({
          where: { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: {} } },
        })
      : Promise.resolve(null),
    client.discovery.groupBy({
      by: ["status"],
      where: { ...ACTIVE_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
    client.discovery.groupBy({
      by: ["typeId"],
      where: { ...ACTIVE_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
    client.discovery.groupBy({
      by: ["areaId"],
      where: { ...ACTIVE_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
    client.discoveryStatusHistory.count({
      where: { changedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
    }),
    client.discoveryStatusHistory.groupBy({
      by: ["newStatus"],
      where: { changedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
    client.discoveryStatusHistory.groupBy({
      by: ["previousStatus", "newStatus"],
      where: { changedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
      _count: { _all: true },
    }),
  ]);

  const typeIds = typeGroups.flatMap(({ typeId }) => (typeId ? [typeId] : []));
  const areaIds = areaGroups.flatMap(({ areaId }) => (areaId ? [areaId] : []));
  const [types, areas] = await Promise.all([
    typeIds.length
      ? client.discoveryType.findMany({
          where: { id: { in: typeIds } },
          select: { id: true, name: true, isActive: true },
        })
      : [],
    areaIds.length
      ? client.discoveryArea.findMany({
          where: { id: { in: areaIds } },
          select: { id: true, name: true, isActive: true },
        })
      : [],
  ]);
  const typeMap = new Map(types.map((item) => [item.id, item]));
  const areaMap = new Map(areas.map((item) => [item.id, item]));
  const statusCount = new Map(
    statusGroups.map(({ status, _count }) => [status, _count._all]),
  );

  return {
    active,
    createdInRange,
    everContacted,
    statusBreakdown: ACTIVE_DISCOVERY_STATUSES.map((status) => ({
      key: status,
      label: formatEnumLabel(status),
      status,
      count: statusCount.get(status) ?? 0,
      shareOfActive: calculatePercentage(statusCount.get(status) ?? 0, active),
    })),
    typeBreakdown: sortBreakdown(
      typeGroups.map(({ typeId, _count }) => {
        const type = typeId ? typeMap.get(typeId) : null;
        return {
          key: typeId ?? UNASSIGNED_KEY,
          label: type?.name ?? (typeId ? "Unavailable Type" : "Unassigned"),
          count: _count._all,
          isActive: type?.isActive ?? null,
        };
      }),
    ),
    areaBreakdown: sortBreakdown(
      areaGroups.map(({ areaId, _count }) => {
        const area = areaId ? areaMap.get(areaId) : null;
        return {
          key: areaId ?? UNASSIGNED_KEY,
          label: area?.name ?? (areaId ? "Unavailable Area" : "Unassigned"),
          count: _count._all,
          isActive: area?.isActive ?? null,
        };
      }),
    ),
    transitionCount,
    transitionsByNewStatus: sortBreakdown(
      transitionGroups.map(({ newStatus, _count }) => ({
        key: newStatus,
        label: formatEnumLabel(newStatus),
        status: newStatus,
        count: _count._all,
      })),
    ),
    transitionPairs: transitionPairGroups
      .map(({ previousStatus, newStatus, _count }) => ({
        previousStatus,
        newStatus,
        count: _count._all,
      }))
      .sort(
        (left, right) =>
          right.count - left.count ||
          `${left.previousStatus ?? ""}:${left.newStatus}`.localeCompare(
            `${right.previousStatus ?? ""}:${right.newStatus}`,
          ),
      ),
  };
}

async function loadContactAnalytics(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
) {
  const where = { contactedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE };
  const [totalLogs, uniqueDiscoveries, modes, attempts, outcomes] =
    await Promise.all([
      client.contactLog.count({ where }),
      client.discovery.count({
        where: {
          ...ACTIVE_DISCOVERY_WHERE,
          contactLogs: { some: { contactedAt: eventRange } },
        },
      }),
      client.contactLog.groupBy({
        by: ["contactMode"],
        where,
        _count: { _all: true },
      }),
      client.contactLog.groupBy({
        by: ["attemptState"],
        where,
        _count: { _all: true },
      }),
      client.contactLog.groupBy({
        by: ["outcome"],
        where,
        _count: { _all: true },
      }),
    ]);
  return {
    totalLogs,
    uniqueDiscoveries,
    contactMode: toStringBreakdown(modes, "contactMode"),
    attemptState: toStringBreakdown(attempts, "attemptState"),
    outcome: toStringBreakdown(outcomes, "outcome"),
  };
}

async function loadTaskAnalytics(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
  now: Date,
) {
  const activeWhere = {
    deletedAt: null,
    discovery: ACTIVE_DISCOVERY_WHERE,
  };
  const [groups, overdue, createdInRange, completedInRange] = await Promise.all([
    client.discoveryTask.groupBy({
      by: ["status"],
      where: activeWhere,
      _count: { _all: true },
    }),
    client.discoveryTask.count({
      where: {
        ...activeWhere,
        status: DiscoveryTaskStatus.PENDING,
        dueAt: { lt: now },
      },
    }),
    client.discoveryTask.count({
      where: { ...activeWhere, createdAt: eventRange },
    }),
    client.discoveryTask.count({
      where: {
        ...activeWhere,
        status: DiscoveryTaskStatus.COMPLETED,
        completedAt: eventRange,
      },
    }),
  ]);
  const countMap = new Map(
    groups.map(({ status, _count }) => [status, _count._all]),
  );
  const current = Object.values(DiscoveryTaskStatus).map((status) => ({
    key: status,
    label: formatEnumLabel(status),
    status,
    count: countMap.get(status) ?? 0,
  }));
  return {
    current,
    pending: countMap.get(DiscoveryTaskStatus.PENDING) ?? 0,
    overdue,
    createdInRange,
    completedInRange,
  };
}

async function loadClaimAnalytics(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
) {
  const activeParent = { discovery: ACTIVE_DISCOVERY_WHERE };
  const [groups, requestedInRange, approvedInRange, rejectedInRange] =
    await Promise.all([
      client.discoveryClaim.groupBy({
        by: ["claimStatus"],
        where: activeParent,
        _count: { _all: true },
      }),
      client.discoveryClaim.count({
        where: { ...activeParent, requestedAt: eventRange },
      }),
      client.discoveryClaim.count({
        where: {
          ...activeParent,
          claimStatus: DiscoveryClaimStatus.APPROVED,
          reviewedAt: eventRange,
        },
      }),
      client.discoveryClaim.count({
        where: {
          ...activeParent,
          claimStatus: DiscoveryClaimStatus.REJECTED,
          reviewedAt: eventRange,
        },
      }),
    ]);
  const countMap = new Map(
    groups.map(({ claimStatus, _count }) => [claimStatus, _count._all]),
  );
  return {
    pending: countMap.get(DiscoveryClaimStatus.PENDING) ?? 0,
    requestedInRange,
    approvedInRange,
    rejectedInRange,
    current: Object.values(DiscoveryClaimStatus).map((status) => ({
      key: status,
      label: formatEnumLabel(status),
      status,
      count: countMap.get(status) ?? 0,
    })),
  };
}

async function loadVerificationAnalytics(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
) {
  const where = { verifiedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE };
  const [totalInRange, groups] = await Promise.all([
    client.discoveryVerification.count({ where }),
    client.discoveryVerification.groupBy({
      by: ["result"],
      where,
      _count: { _all: true },
    }),
  ]);
  const countMap = new Map(
    groups.map(({ result, _count }) => [result, _count._all]),
  );
  return {
    totalInRange,
    results: Object.values(VerificationResult).map((result) => ({
      key: result,
      label: formatEnumLabel(result),
      result,
      count: countMap.get(result) ?? 0,
    })),
  };
}

async function loadSourceAnalytics(client: PrismaClient) {
  const groups = await client.discoverySource.groupBy({
    by: ["sourceType"],
    where: { discovery: ACTIVE_DISCOVERY_WHERE },
    _count: { _all: true },
  });
  const sourceTypes = sortBreakdown(
    groups.map(({ sourceType, _count }) => ({
      key: sourceType || UNKNOWN_KEY,
      label: sourceType || "Unknown",
      count: _count._all,
    })),
  );
  return {
    totalCurrentSources: sourceTypes.reduce((sum, item) => sum + item.count, 0),
    sourceTypes,
    semantics:
      "Current source records linked to active Discoveries; date-range independent." as const,
  };
}

async function loadTimeSeriesEvents(
  client: PrismaClient,
  eventRange: { gte: Date; lt: Date },
  access: {
    discoveries: boolean;
    contacts: boolean;
    tasks: boolean;
    claims: boolean;
  },
): Promise<TimeSeriesEvent[]> {
  const queries: Array<Promise<TimeSeriesEvent[]>> = [];
  if (access.discoveries) {
    queries.push(
      client.discovery
        .findMany({
          where: { ...ACTIVE_DISCOVERY_WHERE, createdAt: eventRange },
          select: { createdAt: true },
        })
        .then((rows) =>
          rows.map(({ createdAt }) => ({
            series: "discoveriesCreated" as const,
            occurredAt: createdAt,
          })),
        ),
      client.discoveryStatusHistory
        .findMany({
          where: { changedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
          select: { changedAt: true },
        })
        .then((rows) =>
          rows.map(({ changedAt }) => ({
            series: "statusTransitions" as const,
            occurredAt: changedAt,
          })),
        ),
    );
  }
  if (access.contacts) {
    queries.push(
      client.contactLog
        .findMany({
          where: { contactedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
          select: { contactedAt: true },
        })
        .then((rows) =>
          rows.map(({ contactedAt }) => ({
            series: "contacts" as const,
            occurredAt: contactedAt,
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
            completedAt: eventRange,
          },
          select: { completedAt: true },
        })
        .then((rows) =>
          rows.flatMap(({ completedAt }) =>
            completedAt
              ? [{ series: "tasksCompleted" as const, occurredAt: completedAt }]
              : [],
          ),
        ),
    );
  }
  if (access.claims) {
    queries.push(
      client.discoveryClaim
        .findMany({
          where: { requestedAt: eventRange, discovery: ACTIVE_DISCOVERY_WHERE },
          select: { requestedAt: true },
        })
        .then((rows) =>
          rows.map(({ requestedAt }) => ({
            series: "claimsRequested" as const,
            occurredAt: requestedAt,
          })),
        ),
    );
  }
  return (await Promise.all(queries)).flat();
}

export function buildTimeSeries(
  range: AnalyticsDateRange,
  events: TimeSeriesEvent[],
): OperationalAnalytics["timeSeries"] {
  const series = [...new Set(events.map(({ series: key }) => key))]
    .sort()
    .map((key) => ({ key, label: timeSeriesLabel(key) }));
  const buckets = makeEmptyBuckets(range);
  const bucketMap = new Map(buckets.map((bucket) => [bucket.start, bucket]));
  for (const event of events) {
    if (event.occurredAt < range.from || event.occurredAt >= range.toExclusive) {
      continue;
    }
    const start = eventBucketStart(event.occurredAt, range).toISOString();
    const bucket = bucketMap.get(start);
    if (bucket) {
      bucket.values[event.series] = (bucket.values[event.series] ?? 0) + 1;
    }
  }
  return { series, buckets };
}

function makeEmptyBuckets(range: AnalyticsDateRange): TimeSeriesBucket[] {
  const buckets: TimeSeriesBucket[] = [];
  let cursor = bucketFloor(range.from, range);
  while (cursor < range.toExclusive) {
    buckets.push({
      start: cursor.toISOString(),
      label: bucketLabel(cursor, range.bucketSize),
      values: {},
    });
    cursor = nextBucket(cursor, range.bucketSize);
  }
  return buckets;
}

function eventBucketStart(value: Date, range: AnalyticsDateRange) {
  if (range.bucketSize === "week") {
    const index = Math.floor(
      (startOfUtcDay(value).getTime() - startOfUtcDay(range.from).getTime()) /
        (7 * DAY_MS),
    );
    return new Date(startOfUtcDay(range.from).getTime() + index * 7 * DAY_MS);
  }
  return bucketFloor(value, range);
}

function bucketFloor(value: Date, range: AnalyticsDateRange) {
  if (range.bucketSize === "month") {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1));
  }
  return startOfUtcDay(value);
}

function nextBucket(value: Date, bucketSize: AnalyticsDateRange["bucketSize"]) {
  if (bucketSize === "month") {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 1));
  }
  return new Date(value.getTime() + (bucketSize === "week" ? 7 : 1) * DAY_MS);
}

function bucketLabel(value: Date, bucketSize: AnalyticsDateRange["bucketSize"]) {
  return bucketSize === "month"
    ? value.toISOString().slice(0, 7)
    : value.toISOString().slice(0, 10);
}

function timeSeriesLabel(value: TimeSeriesName) {
  const labels: Record<TimeSeriesName, string> = {
    discoveriesCreated: "Discoveries created",
    contacts: "Contact Logs",
    statusTransitions: "Status transitions",
    tasksCompleted: "Tasks completed",
    claimsRequested: "Claims requested",
  };
  return labels[value];
}

export function calculatePercentage(numerator: number, denominator: number) {
  if (denominator <= 0 || numerator <= 0) return 0;
  return Math.round((numerator / denominator) * 1_000) / 10;
}

function toStringBreakdown<
  T extends Record<K, string | null> & { _count: { _all: number } },
  K extends keyof T,
>(rows: T[], key: K): CountBreakdown[] {
  return sortBreakdown(
    rows.map((row) => {
      const value = row[key] as string | null;
      return {
        key: value || UNKNOWN_KEY,
        label: value || "Unknown",
        count: row._count._all,
      };
    }),
  );
}

function sortBreakdown<T extends CountBreakdown>(rows: T[]): T[] {
  return [...rows].sort(
    (left, right) =>
      right.count - left.count || left.label.localeCompare(right.label),
  );
}

function formatEnumLabel(value: string) {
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

function startOfUtcDay(value: Date) {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

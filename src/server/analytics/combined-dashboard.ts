import { DiscoveryTaskStatus, type PrismaClient } from "@prisma/client";

import { ACTIVE_DISCOVERY_WHERE, CURRENT_DISCOVERY_STATUSES, CURRENT_DISCOVERY_WHERE, canReviewWorkflowMigration, formatWorkflowStatus } from "@/lib/discovery-workflow";
import { assertPasswordChangeState } from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";

import { getDashboardData } from "./dashboard";
import { addDays, nepalDate, serializeDashboardPeriod, type DashboardPeriod } from "./dashboard-period";

export type DashboardSection = "overview" | "phase" | "contact" | "tasks" | "staff" | "migration";

export async function getCombinedDashboardSection(client: PrismaClient, actor: AuthUser, section: DashboardSection, period: DashboardPeriod, now = new Date()) {
  assertPasswordChangeState(actor);
  const discoveries = actor.permissions.includes("DISCOVERY_VIEW");
  const contacts = discoveries && actor.permissions.includes("CONTACT_VIEW");
  const tasks = discoveries && actor.permissions.includes("TASK_VIEW");

  switch (section) {
    case "overview": {
      const data = await getDashboardData(client, actor, now, { includeRecentActivity: false, includeUpcoming: false });
      return { discoverySummary: data.discoverySummary, contactSummary: data.contactSummary, taskSummary: data.taskSummary && {
        pending: data.taskSummary.pending,
        overdue: data.taskSummary.overdue,
      } };
    }
    case "phase": {
      if (!discoveries) return null;
      const groups = await client.discovery.groupBy({ by: ["status"], where: CURRENT_DISCOVERY_WHERE, _count: { _all: true } });
      const counts = new Map(groups.map(({ status, _count }) => [status, _count._all]));
      return CURRENT_DISCOVERY_STATUSES.map((status) => ({ key: status, label: formatWorkflowStatus(status), count: counts.get(status) ?? 0 }));
    }
    case "contact": {
      if (!contacts) return null;
      const rows = await client.contactLog.findMany({
        where: { discovery: ACTIVE_DISCOVERY_WHERE, contactedAt: { gte: period.from, lt: period.toExclusive } },
        select: { discoveryId: true, contactedAt: true },
      });
      const buckets = makeContactBuckets(period);
      const counts = new Map(buckets.map((bucket) => [bucket.key, 0]));
      for (const row of rows) {
        const key = bucketKey(nepalDate(row.contactedAt), period.bucketSize);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return {
        period: serializeDashboardPeriod(period),
        totalLogs: rows.length,
        uniqueDiscoveries: new Set(rows.map((row) => row.discoveryId)).size,
        buckets: buckets.map((bucket) => ({ ...bucket, count: counts.get(bucket.key) ?? 0 })),
      };
    }
    case "tasks": {
      if (!tasks) return null;
      const groups = await client.discoveryTask.groupBy({
        by: ["status"], where: { deletedAt: null, discovery: ACTIVE_DISCOVERY_WHERE }, _count: { _all: true },
      });
      const counts = new Map(groups.map(({ status, _count }) => [status, _count._all]));
      const overdue = await client.discoveryTask.count({ where: {
        status: DiscoveryTaskStatus.PENDING, deletedAt: null, discovery: ACTIVE_DISCOVERY_WHERE, dueAt: { lt: now },
      } });
      return [
        { key: "PENDING", label: "Pending", count: counts.get(DiscoveryTaskStatus.PENDING) ?? 0 },
        { key: "OVERDUE", label: "Overdue subset", count: overdue },
        { key: "COMPLETED", label: "Completed", count: counts.get(DiscoveryTaskStatus.COMPLETED) ?? 0 },
        { key: "CANCELLED", label: "Cancelled", count: counts.get(DiscoveryTaskStatus.CANCELLED) ?? 0 },
      ];
    }
    case "staff": {
      if (!actor.permissions.includes("ANALYTICS_VIEW") || !actor.permissions.includes("ANALYTICS_STAFF_VIEW")) return null;
      const claims = discoveries && actor.permissions.includes("CLAIM_VIEW");
      const verifications = discoveries && actor.permissions.includes("VERIFICATION_VIEW");
      const [contactGroups, taskGroups, claimGroups, verificationGroups] = await Promise.all([
        contacts ? client.contactLog.groupBy({ by: ["createdById"], where: { discovery: ACTIVE_DISCOVERY_WHERE, contactedAt: { gte: period.from, lt: period.toExclusive } }, _count: { _all: true } }) : [],
        tasks ? client.discoveryTask.groupBy({ by: ["assignedToId"], where: { deletedAt: null, discovery: ACTIVE_DISCOVERY_WHERE, status: DiscoveryTaskStatus.PENDING }, _count: { _all: true } }) : [],
        claims ? client.discoveryClaim.groupBy({ by: ["reviewedById"], where: { discovery: ACTIVE_DISCOVERY_WHERE, reviewedAt: { gte: period.from, lt: period.toExclusive } }, _count: { _all: true } }) : [],
        verifications ? client.discoveryVerification.groupBy({ by: ["verifiedById"], where: { discovery: ACTIVE_DISCOVERY_WHERE, verifiedAt: { gte: period.from, lt: period.toExclusive } }, _count: { _all: true } }) : [],
      ]);
      const userIds = [...new Set([
        ...contactGroups.flatMap((row) => row.createdById ? [row.createdById] : []),
        ...taskGroups.flatMap((row) => row.assignedToId ? [row.assignedToId] : []),
        ...claimGroups.flatMap((row) => row.reviewedById ? [row.reviewedById] : []),
        ...verificationGroups.flatMap((row) => row.verifiedById ? [row.verifiedById] : []),
      ])];
      const users = await client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
      const names = new Map(users.map((user) => [user.id, user.name]));
      type StaffRow = { key: string; name: string; contactLogs: number | null; pendingTasks: number | null; claimsReviewed: number | null; verifications: number | null };
      const byUser = new Map<string, StaffRow>();
      const ensure = (id: string | null) => {
        const key = id ?? "unassigned";
        let row = byUser.get(key);
        if (!row) {
          row = { key, name: id ? names.get(id) ?? "Former employee" : "Unattributed / unassigned",
            contactLogs: contacts ? 0 : null, pendingTasks: tasks ? 0 : null,
            claimsReviewed: claims ? 0 : null, verifications: verifications ? 0 : null };
          byUser.set(key, row);
        }
        return row;
      };
      for (const row of contactGroups) {
        ensure(row.createdById).contactLogs = row._count._all;
      }
      for (const row of taskGroups) {
        ensure(row.assignedToId).pendingTasks = row._count._all;
      }
      for (const row of claimGroups) ensure(row.reviewedById).claimsReviewed = row._count._all;
      for (const row of verificationGroups) ensure(row.verifiedById).verifications = row._count._all;
      return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
    }
    case "migration": {
      if (!canReviewWorkflowMigration(actor)) return null;
      const [pending, excluded] = await Promise.all([
        client.discoveryWorkflowMigration.count({ where: { state: "PENDING", discovery: { deletedAt: null } } }),
        client.discoveryWorkflowMigration.count({ where: { state: "EXCLUDED", discovery: { deletedAt: null } } }),
      ]);
      return [
        { key: "pendingMigration", label: "Pending Migration Review", count: pending, href: "/app/admin/migration-review?state=PENDING" },
        { key: "excludedMigration", label: "Excluded Migration Records", count: excluded, href: "/app/admin/migration-review?state=EXCLUDED" },
      ];
    }
  }
}

function makeContactBuckets(period: DashboardPeriod) {
  const result: Array<{ key: string; label: string }> = [];
  let cursor = period.fromDate;
  const last = nepalDate(new Date(period.toExclusive.getTime() - 1));
  while (cursor <= last) {
    const key = bucketKey(cursor, period.bucketSize);
    if (result.at(-1)?.key !== key) result.push({ key, label: key });
    cursor = addDays(cursor, 1);
  }
  return result;
}

function bucketKey(date: string, size: DashboardPeriod["bucketSize"]) {
  if (size === "month") return date.slice(0, 7);
  if (size === "week") {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    return addDays(date, -((day + 6) % 7));
  }
  return date;
}

import { ACTIVE_DISCOVERY_STATUSES, ACTIVE_DISCOVERY_WHERE } from "@/lib/discovery-workflow";
import { Prisma, type PrismaClient } from "@prisma/client";
import { DAY_MS, MARKETING_PROSPECT_STATUSES, MARKETING_STAGES, formatMarketingStatus, type MarketingData, type MarketingSignals } from "@/lib/marketing";
import type { AnalyticsDateRange } from "@/server/analytics/analytics-types";
import { getOperationalAnalytics } from "@/server/analytics/operational-analytics";
import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";
import { AuthError } from "@/server/auth/errors";

export async function getMarketingOverview(client: PrismaClient, actor: AuthUser, range: AnalyticsDateRange, now = new Date()): Promise<MarketingData> {
  assertPasswordChangeState(actor);
  assertPermission(actor, "ANALYTICS_VIEW");
  // Reuse operational metric definitions without querying unrelated claims or verification data.
  const permittedActor = { ...actor, permissions: actor.permissions.filter((key) => ["ANALYTICS_VIEW", "DISCOVERY_VIEW", "CONTACT_VIEW", "TASK_VIEW", "SOURCE_VIEW"].includes(key)) };
  const effectiveRange = marketingObservedRange(range, now);
  const [analytics, signals] = await Promise.all([
    getOperationalAnalytics(client, permittedActor, effectiveRange, now),
    loadMarketingSignals(client, permittedActor, effectiveRange, now),
  ]);
  return { analytics, signals };
}

// A future period cannot be used as a zero-activity historical baseline.
export function marketingObservedRange(range: AnalyticsDateRange, now: Date): AnalyticsDateRange {
  const toExclusive = new Date(Math.min(now.getTime(), range.toExclusive.getTime()));
  if (!Number.isFinite(range.from.getTime()) || !Number.isFinite(toExclusive.getTime()) || range.from >= toExclusive) {
    throw new AuthError("VALIDATION_ERROR", "Choose a marketing period that contains elapsed time, not a future-only period.", 400);
  }
  return { ...range, toExclusive };
}

export async function loadMarketingSignals(client: PrismaClient, actor: AuthUser, range: AnalyticsDateRange, now: Date): Promise<MarketingSignals | null> {
  assertPasswordChangeState(actor);
  assertPermission(actor, "ANALYTICS_VIEW");
  if (!actor.permissions.includes("DISCOVERY_VIEW")) return null;
  const contacts = actor.permissions.includes("CONTACT_VIEW");
  const tasks = actor.permissions.includes("TASK_VIEW");
  const sources = actor.permissions.includes("SOURCE_VIEW");
  const eventRange = { gte: range.from, lt: range.toExclusive };
  const previousFrom = new Date(range.from.getTime() - (range.toExclusive.getTime() - range.from.getTime()));
  const [qualityRows, history, likelihood, warmWithoutTask, missingOutcomes, withoutSource, previousContacts, prospects, areaRoutes] = await Promise.all([
    client.$queryRaw<MarketingSignals["quality"][]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE NOT (
          CASE WHEN d."phoneContacts" IS NULL OR d."phoneContacts" = 'null'::jsonb
            THEN COALESCE(BTRIM(d.phone), '') <> ''
            ELSE EXISTS (
              SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(d."phoneContacts") = 'object' THEN d."phoneContacts" ELSE '{}'::jsonb END) AS slot
              WHERE slot.key IN ('ownerPrimary', 'ownerSecondary', 'hotelPrimary', 'hotelSecondary', 'primary', 'secondary', 'third', 'fourth')
                AND COALESCE(BTRIM(slot.value ->> 'number'), '') <> ''
            ) END
        ))::int AS "missingPhone",
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(d."ownerContactName"), '') = '')::int AS "missingOwner",
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(d."propertyName"), '') = '')::int AS "missingPropertyName",
        COUNT(*) FILTER (WHERE d."areaId" IS NULL)::int AS "missingArea",
        COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM "DiscoveryTrailRouteAssignment" link WHERE link."discoveryId" = d.id))::int AS "missingTrailRoutes",
        COUNT(*) FILTER (WHERE d."typeId" IS NULL)::int AS "missingType",
        COUNT(*) FILTER (WHERE d."updatedAt" < ${new Date(now.getTime() - 30 * DAY_MS)})::int AS "staleRecords"
      FROM "Discovery" d WHERE d."deletedAt" IS NULL AND d.status::text IN (${Prisma.join([...ACTIVE_DISCOVERY_STATUSES])})
    `),
    Promise.all(MARKETING_STAGES.map(async (status) => ({
      key: status, label: formatMarketingStatus(status),
      count: await client.discovery.count({ where: { ...ACTIVE_DISCOVERY_WHERE, statusHistory: { some: { newStatus: status, changedAt: eventRange } } } }),
    }))),
    client.discovery.groupBy({ by: ["onboardingLikelihood"], where: { ...ACTIVE_DISCOVERY_WHERE }, _count: { _all: true } }),
    tasks ? client.discovery.count({ where: { ...ACTIVE_DISCOVERY_WHERE, onboardingLikelihood: { gte: 4 }, tasks: { none: { deletedAt: null, status: "PENDING" } } } }) : null,
    contacts ? client.contactLog.count({ where: { discovery: ACTIVE_DISCOVERY_WHERE, contactedAt: eventRange, OR: [{ outcome: null }, { outcome: "" }] } }) : null,
    sources ? client.discovery.count({ where: { ...ACTIVE_DISCOVERY_WHERE, sources: { none: {} } } }) : null,
    contacts ? client.contactLog.count({ where: { discovery: ACTIVE_DISCOVERY_WHERE, contactedAt: { gte: previousFrom, lt: range.from } } }) : null,
    client.discovery.findMany({
      where: { ...ACTIVE_DISCOVERY_WHERE, status: { in: [...MARKETING_PROSPECT_STATUSES] }, onboardingLikelihood: { gte: 4 } },
      select: { id: true, fid: true, propertyName: true, name: true, status: true, onboardingLikelihood: true },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }], take: 10,
    }),
    client.$queryRaw<MarketingSignals["areaRoutes"]>(Prisma.sql`
      SELECT route.id::text AS "routeKey", route.name AS "routeName",
        d."areaId", a.name AS "areaName", a."isActive" AS "areaIsActive", COUNT(DISTINCT d.id)::int AS count
      FROM "Discovery" d
      JOIN "DiscoveryTrailRouteAssignment" link ON link."discoveryId" = d.id
      JOIN "DiscoveryTrailRoute" route ON route.id = link."trailRouteId"
      LEFT JOIN "DiscoveryArea" a ON a.id = d."areaId"
      WHERE d."deletedAt" IS NULL AND d.status::text IN (${Prisma.join([...ACTIVE_DISCOVERY_STATUSES])})
      GROUP BY route.id, route.name, d."areaId", a.name, a."isActive"
      ORDER BY count DESC, "routeKey" ASC, d."areaId" ASC NULLS LAST
    `),
  ]);
  const ratings = new Map(likelihood.map((row) => [row.onboardingLikelihood, row._count._all]));
  // A property has one direct Area, but can contribute once to each of several routes.
  const routes = new Map<string, MarketingSignals["trailRoutes"][number]>();
  for (const row of areaRoutes) {
    const route = routes.get(row.routeKey);
    if (route) route.count += row.count;
    else routes.set(row.routeKey, { key: row.routeKey, label: row.routeName, count: row.count });
  }
  return {
    quality: qualityRows[0], history,
    areaRoutes, trailRoutes: [...routes.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    likelihood: [null, 1, 2, 3, 4, 5].map((rating) => ({ key: String(rating), label: rating === null ? "Not assessed" : `${rating} / 5`, count: ratings.get(rating) ?? 0 })),
    warmWithoutTask, missingOutcomes, withoutSource, previousContacts,
    previousRange: { from: previousFrom.toISOString(), toExclusive: range.from.toISOString() }, prospects,
  };
}

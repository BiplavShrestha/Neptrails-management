import { randomUUID } from "node:crypto";

import {
  AreaBackfillStatus,
  DiscoveryAreaAssignmentStatus,
  DiscoveryAreaDetectionJobStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { readDiscoveryLocations, type DiscoveryLocation } from "@/server/discoveries/discovery-gis";
import { queueAreaDetection } from "./area-detection";
import { getNominatimConfig } from "./nominatim";

export const AREA_BACKFILL_CONFIRMATION = "START ONE-TIME AREA BACKFILL";
const AREA_BACKFILL_LOCK_ID = BigInt("8191003118");
const AREA_BACKFILL_BATCH_SIZE = 10;
const AREA_BACKFILL_MAX_QUEUED = 20;

type BackfillCount = { count: number; maxFid: number | null };
type BackfillRow = { id: string; fid: number; locationRevision: number };

export async function getAreaBackfillOverview(client: PrismaClient, actor: AuthUser) {
  authorize(actor);
  const [eligible, run] = await Promise.all([
    readEligibleCoordinatesCount(client),
    client.areaBackfillRun.findFirst({ orderBy: { createdAt: "desc" } }),
  ]);
  return {
    eligibleCount: eligible.count,
    run: run ? {
      id: run.id,
      status: run.status,
      totalEligible: run.totalEligible,
      scannedCount: run.scannedCount,
      queuedCount: run.queuedCount,
      processedCount: run.processedCount,
      failedCount: run.failedCount,
      cursorFid: run.cursorFid,
      failureCode: run.failureCode,
      startedAt: run.createdAt,
      updatedAt: run.updatedAt,
      finishedAt: run.finishedAt,
    } : null,
    enabled: process.env.AREA_BACKFILL_ENABLED === "true",
    geocodingEnabled: process.env.NOMINATIM_ENABLED === "true",
  };
}

export async function startAreaBackfill(
  client: PrismaClient,
  actor: AuthUser,
  input: { expectedCount: number; confirmation: string },
) {
  authorize(actor);
  await assertActorStillAuthorized(client, actor.id);
  if (process.env.AREA_BACKFILL_ENABLED !== "true") throw new AuthError("AREA_BACKFILL_DISABLED", "Enable AREA_BACKFILL_ENABLED after reviewing the one-time backfill plan.", 409);
  if (process.env.NOMINATIM_ENABLED !== "true") throw new AuthError("AREA_BACKFILL_DISABLED", "Enable a configured geocoding service before starting a backfill.", 409);
  const config = getNominatimConfig();
  if (config.isPublicService && process.env.AREA_BACKFILL_PUBLIC_CONFIRMED !== "true") {
    throw new AuthError("AREA_BACKFILL_DISABLED", "Confirm the current public Nominatim policy and one-time workload before using the public service for backfill.", 409);
  }
  if (input.confirmation !== AREA_BACKFILL_CONFIRMATION) throw new AuthError("VALIDATION_ERROR", `Enter the confirmation text: ${AREA_BACKFILL_CONFIRMATION}.`, 400);
  const eligible = await readEligibleCoordinatesCount(client);
  const currentCount = eligible.count;
  if (input.expectedCount !== currentCount) throw new AuthError("AREA_BACKFILL_COUNT_CHANGED", `Eligible Discovery count changed. Review the new count (${currentCount}) before starting.`, 409);
  if (currentCount === 0 || eligible.maxFid === null) throw new AuthError("AREA_BACKFILL_EMPTY", "There are no eligible Discoveries with coordinates to backfill.", 409);

  try {
    return await client.$transaction(async (transaction) => {
      await assertActorStillAuthorized(transaction, actor.id);
      const run = await transaction.areaBackfillRun.create({
        data: { id: randomUUID(), startedById: actor.id, totalEligible: currentCount, maxFid: eligible.maxFid!, status: AreaBackfillStatus.RUNNING },
        select: { id: true, status: true, totalEligible: true, createdAt: true },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_AREA_BACKFILL_STARTED",
          entityType: "AreaBackfillRun",
          entityId: run.id,
          entityLabel: `One-time Area backfill (${currentCount})`,
          newValue: { status: run.status, totalEligible: run.totalEligible },
          metadata: { providerKey: config.providerKey, publicService: config.isPublicService },
        },
        select: { id: true },
      });
      return run;
    }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new AuthError("AREA_BACKFILL_ALREADY_USED", "The one-time backfill has already been started and cannot be restarted.", 409);
    throw error;
  }
}

export async function setAreaBackfillStatus(
  client: PrismaClient,
  actor: AuthUser,
  action: "pause" | "resume",
  reasonValue: string,
) {
  authorize(actor);
  const reason = reasonValue.trim().slice(0, 2_000);
  if (!reason) throw new AuthError("VALIDATION_ERROR", "Provide a reason for changing backfill status.", 400);
  await assertActorStillAuthorized(client, actor.id);
  if (action === "resume") {
    if (process.env.AREA_BACKFILL_ENABLED !== "true" || process.env.NOMINATIM_ENABLED !== "true") throw new AuthError("AREA_BACKFILL_DISABLED", "Enable the backfill and geocoding settings before resuming.", 409);
  }
  return client.$transaction(async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id);
    const run = await transaction.areaBackfillRun.findFirst({ orderBy: { createdAt: "desc" } });
    if (!run) throw new AuthError("AREA_BACKFILL_NOT_FOUND", "No Area backfill run exists.", 404);
    if (run.status === AreaBackfillStatus.COMPLETED || run.status === AreaBackfillStatus.FAILED) throw new AuthError("AREA_BACKFILL_COMPLETE", "A completed or failed one-time backfill cannot be resumed.", 409);
    const status = action === "pause" ? AreaBackfillStatus.PAUSED : AreaBackfillStatus.RUNNING;
    const updated = await transaction.areaBackfillRun.update({ where: { id: run.id }, data: { status, failureCode: null, finishedAt: null }, select: { id: true, status: true, totalEligible: true, scannedCount: true, queuedCount: true, processedCount: true, failedCount: true } });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: action === "pause" ? "DISCOVERY_AREA_BACKFILL_PAUSED" : "DISCOVERY_AREA_BACKFILL_RESUMED",
        entityType: "AreaBackfillRun",
        entityId: run.id,
        entityLabel: "One-time Area backfill",
        oldValue: { status: run.status },
        newValue: { status, reason },
      },
      select: { id: true },
    });
    return updated;
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function queueNextAreaBackfillBatch(client: PrismaClient): Promise<boolean> {
  const run = await client.areaBackfillRun.findFirst({ where: { status: AreaBackfillStatus.RUNNING }, orderBy: { createdAt: "asc" }, select: { id: true, cursorFid: true, maxFid: true } });
  if (!run) return false;
  if (process.env.AREA_BACKFILL_ENABLED !== "true" || process.env.NOMINATIM_ENABLED !== "true") {
    await client.areaBackfillRun.updateMany({ where: { id: run.id, status: AreaBackfillStatus.RUNNING }, data: { status: AreaBackfillStatus.PAUSED, failureCode: "BACKFILL_OR_GEOCODING_DISABLED" } });
    return false;
  }

  return client.$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${AREA_BACKFILL_LOCK_ID})`;
    const currentRun = await transaction.areaBackfillRun.findUnique({ where: { id: run.id }, select: { id: true, cursorFid: true, maxFid: true, status: true, scannedCount: true, queuedCount: true } });
    if (!currentRun || currentRun.status !== AreaBackfillStatus.RUNNING) return false;
    const inFlight = await transaction.discoveryAreaDetectionJob.count({
      where: { backfillRunId: currentRun.id, status: { in: [DiscoveryAreaDetectionJobStatus.QUEUED, DiscoveryAreaDetectionJobStatus.PROCESSING, DiscoveryAreaDetectionJobStatus.RETRY_WAIT] } },
    });
    if (inFlight >= AREA_BACKFILL_MAX_QUEUED) return false;

    const rows = await transaction.$queryRaw<BackfillRow[]>(Prisma.sql`
      SELECT
        "id"::text AS "id",
        "fid" AS "fid",
        "locationRevision" AS "locationRevision"
      FROM "Discovery"
      WHERE "deletedAt" IS NULL
        AND "areaId" IS NULL
        AND ("areaAssignmentSource" IS NULL OR "areaAssignmentSource" <> 'MANUAL')
        AND "locationCoordinate" IS NOT NULL
        AND "fid" > ${currentRun.cursorFid}
        AND "fid" <= ${currentRun.maxFid}
      ORDER BY "fid" ASC
      LIMIT ${AREA_BACKFILL_BATCH_SIZE}
    `);
    if (!rows.length) {
      if (inFlight > 0) return false;
      await transaction.areaBackfillRun.update({ where: { id: currentRun.id }, data: { status: AreaBackfillStatus.COMPLETED, finishedAt: new Date(), failureCode: null }, select: { id: true } });
      return true;
    }
    const locations = await readDiscoveryLocations(transaction, rows.map(({ id }) => id));
    let queuedCount = 0;
    for (const row of rows) {
      const coordinates: DiscoveryLocation | null = locations.get(row.id) ?? null;
      if (!coordinates) continue;
      const result = await queueAreaDetection(transaction, {
        discoveryId: row.id,
        coordinates,
        locationRevision: row.locationRevision,
        backfillRunId: currentRun.id,
      });
      if (!result.created) continue;
      queuedCount += 1;
      await transaction.discovery.update({ where: { id: row.id }, data: { areaAssignmentStatus: DiscoveryAreaAssignmentStatus.DETECTING }, select: { id: true } });
      await transaction.discoveryAreaAssignmentHistory.create({ data: { discoveryId: row.id, source: null, status: DiscoveryAreaAssignmentStatus.DETECTING, action: "AREA_BACKFILL_QUEUED" }, select: { id: true } });
      await transaction.auditLog.create({ data: { action: "DISCOVERY_AREA_BACKFILL_QUEUED", entityType: "Discovery", entityId: row.id, entityLabel: `Discovery ${row.fid}`, newValue: { status: DiscoveryAreaAssignmentStatus.DETECTING }, metadata: { backfillRunId: currentRun.id, coordinateHash: result.coordinateHash } }, select: { id: true } });
    }
    const lastFid = rows.at(-1)!.fid;
    await transaction.areaBackfillRun.update({
      where: { id: currentRun.id },
      data: { cursorFid: lastFid, scannedCount: { increment: rows.length }, queuedCount: { increment: queuedCount } },
      select: { id: true },
    });
    return true;
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 30_000 });
}

async function readEligibleCoordinatesCount(client: PrismaClient): Promise<{ count: number; maxFid: number | null }> {
  const rows = await client.$queryRaw<BackfillCount[]>(Prisma.sql`
    SELECT COUNT(*)::integer AS "count", MAX("fid")::integer AS "maxFid"
    FROM "Discovery"
    WHERE "deletedAt" IS NULL
      AND "areaId" IS NULL
      AND ("areaAssignmentSource" IS NULL OR "areaAssignmentSource" <> 'MANUAL')
      AND "locationCoordinate" IS NOT NULL
  `);
  return { count: rows[0]?.count ?? 0, maxFid: rows[0]?.maxFid ?? null };
}

async function assertActorStillAuthorized(client: Pick<PrismaClient, "user">, actorId: string): Promise<void> {
  const user = await client.user.findUnique({ where: { id: actorId }, select: authUserSelect });
  if (!user?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  authorize(toAuthUser(user));
}

function authorize(actor: AuthUser): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, "AREA_ADMIN");
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

import { randomUUID } from "node:crypto";

import {
  AreaNotificationType,
  DiscoveryAreaAssignmentSource,
  DiscoveryAreaAssignmentStatus,
  DiscoveryAreaDetectionJobStatus,
  DiscoveryAreaNameSource,
  DiscoveryAreaReviewStatus,
  DiscoveryAreaSuggestionStatus,
  NominatimRequestStatus,
  OsmObjectType,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";

import {
  AREA_DETECTION_LEASE_MS,
  AREA_DETECTION_MAX_ATTEMPTS,
  AREA_DETECTION_RETRY_DELAYS_MS,
  NOMINATIM_RATE_GATE_LOCK_ID,
  createAreaActionNotifications,
  isCurrentAreaDetectionResult,
} from "./area-detection";
import {
  areaGeocodeCacheKey,
  coordinateFingerprint,
  getNominatimConfig,
  isWithinNepalCoordinateEnvelope,
  localityIdentityKey,
  NOMINATIM_CACHE_TTL_MS,
  NominatimError,
  normalizedCoordinatePair,
  reverseGeocodeNepalLocality,
  type DiscoveryCoordinates,
  type NominatimConfig,
  type NominatimLocality,
} from "./nominatim";
import { getNextNominatimRequestAt } from "./nominatim-rate-limit";
import { queueNextAreaBackfillBatch } from "./area-backfill";
import { readDiscoveryLocations } from "@/server/discoveries/discovery-gis";

const MAX_SLUG_LENGTH = 200;

type ClaimedJob = {
  id: string;
  discoveryId: string;
  coordinateHash: string;
  locationRevision: number;
  attemptCount: number;
  forceRefresh: boolean;
  ignoreRejectedSuggestion: boolean;
  requestedById: string | null;
  backfillRunId: string | null;
  leaseToken: string;
};

type DiscoverySnapshot = {
  id: string;
  areaId: string | null;
  areaAssignmentSource: DiscoveryAreaAssignmentSource | null;
  areaAssignmentStatus: DiscoveryAreaAssignmentStatus;
  locationRevision: number;
  deletedAt: Date | null;
};

type Reservation = { requestLogId: string } | { nextAt: Date };

export async function processNextAreaDetectionJob(
  client: PrismaClient,
  options: { now?: Date; fetcher?: typeof fetch } = {},
): Promise<boolean> {
  const now = options.now ?? new Date();
  await queueNextAreaBackfillBatch(client);
  if (process.env.NOMINATIM_ENABLED !== "true") return false;
  const job = await claimNextJob(client, now);
  if (!job) return false;

  try {
    const beforeRequest = await readCurrentSnapshot(client, job.discoveryId);
    const coordinates = (await readDiscoveryLocations(client, [job.discoveryId])).get(job.discoveryId) ?? null;
    if (!beforeRequest || beforeRequest.deletedAt || !coordinates ||
      !isCurrentAreaDetectionResult(job, beforeRequest, coordinates)) {
      await markJobStale(client, job, "DISCOVERY_LOCATION_CHANGED_BEFORE_PROCESSING");
      return true;
    }

    if (!isWithinNepalCoordinateEnvelope(coordinates)) {
      await finishNoLocality(client, job, "COORDINATES_OUTSIDE_NEPAL");
      return true;
    }

    const config = getNominatimConfig();
    let cached = job.forceRefresh
      ? null
      : await client.nominatimGeocodeCache.findUnique({
          where: {
            providerKey_coordinateHash: {
              providerKey: areaGeocodeCacheKey(config),
              coordinateHash: job.coordinateHash,
            },
          },
          select: { result: true, noResult: true, expiresAt: true },
        });
    if (!job.forceRefresh && (!cached || cached.expiresAt <= now)) {
      // Keep useful old results. Old negative entries came from the strict
      // locality-object rule, so they must not block the corrected lookup.
      const legacy = await client.nominatimGeocodeCache.findUnique({
        where: { providerKey_coordinateHash: { providerKey: config.providerKey, coordinateHash: job.coordinateHash } },
        select: { result: true, noResult: true, expiresAt: true },
      });
      if (legacy && !legacy.noResult && legacy.expiresAt > now && readCachedLocality(legacy.result)) cached = legacy;
    }
    if (cached && cached.expiresAt > now) {
      const locality = cached.noResult ? null : readCachedLocality(cached.result);
      await finishDetection(client, job, coordinates, locality, "CACHE");
      return true;
    }

    const reservation = await reserveNominatimRequest(
      client,
      config,
      job.coordinateHash,
      now,
    );
    if ("nextAt" in reservation) {
      await rescheduleForRateLimit(client, job, reservation.nextAt);
      return true;
    }

    try {
      const locality = await reverseGeocodeNepalLocality(
        config,
        normalizedCoordinatePair(coordinates),
        options.fetcher,
      );
      await finishRequestLog(client, reservation.requestLogId, {
        status: NominatimRequestStatus.SUCCESS,
      });
      await storeCache(client, config, job.coordinateHash, locality, new Date());
      await finishDetection(client, job, coordinates, locality, "NOMINATIM");
    } catch (error) {
      const failure = toNominatimError(error);
      await finishRequestLog(client, reservation.requestLogId, {
        status: failure.code === "CONFIGURATION"
          ? NominatimRequestStatus.PERMANENT_FAILURE
          : NominatimRequestStatus.RETRYABLE_FAILURE,
        httpStatus: failure.httpStatus,
        retryAfterUntil: failure.retryAfterUntil,
      });
      if (failure.retryAfterUntil) {
        await extendProviderSuspension(client, failure.retryAfterUntil);
      }
      await failOrRetryJob(client, job, failure);
    }
  } catch (error) {
    const failure = toNominatimError(error);
    await failOrRetryJob(client, job, failure);
  }
  return true;
}

async function claimNextJob(client: PrismaClient, now: Date): Promise<ClaimedJob | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = await client.discoveryAreaDetectionJob.findFirst({
      where: {
        OR: [
          { status: DiscoveryAreaDetectionJobStatus.QUEUED, availableAt: { lte: now } },
          { status: DiscoveryAreaDetectionJobStatus.RETRY_WAIT, availableAt: { lte: now } },
          { status: DiscoveryAreaDetectionJobStatus.PROCESSING, leaseExpiresAt: { lte: now } },
        ],
      },
      orderBy: [{ availableAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, status: true },
    });
    if (!candidate) return null;

    const leaseToken = randomUUID();
    const changed = await client.discoveryAreaDetectionJob.updateMany({
      where: {
        id: candidate.id,
        status: candidate.status,
        ...(candidate.status === DiscoveryAreaDetectionJobStatus.PROCESSING
          ? { leaseExpiresAt: { lte: now } }
          : { availableAt: { lte: now } }),
      },
      data: {
        status: DiscoveryAreaDetectionJobStatus.PROCESSING,
        leaseToken,
        leaseExpiresAt: new Date(now.getTime() + AREA_DETECTION_LEASE_MS),
      },
    });
    if (changed.count !== 1) continue;

    const claimed = await client.discoveryAreaDetectionJob.findUnique({
      where: { id: candidate.id },
      select: {
        id: true,
        discoveryId: true,
        coordinateHash: true,
        locationRevision: true,
        attemptCount: true,
        forceRefresh: true,
        ignoreRejectedSuggestion: true,
        requestedById: true,
        backfillRunId: true,
        leaseToken: true,
      },
    });
    if (claimed?.leaseToken === leaseToken) return claimed as ClaimedJob;
  }
  return null;
}

async function readCurrentSnapshot(
  client: PrismaClient,
  discoveryId: string,
): Promise<DiscoverySnapshot | null> {
  return client.discovery.findUnique({
    where: { id: discoveryId },
    select: {
      id: true,
      areaId: true,
      areaAssignmentSource: true,
      areaAssignmentStatus: true,
      locationRevision: true,
      deletedAt: true,
    },
  });
}

export async function reserveNominatimRequest(
  client: PrismaClient,
  config: NominatimConfig,
  coordinateHash: string,
  now: Date,
): Promise<Reservation> {
  return client.$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${NOMINATIM_RATE_GATE_LOCK_ID})`;
    const gate = await transaction.nominatimRequestGate.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
      select: { lastRequestedAt: true, suspendedUntil: true },
    });
    const windowStart = new Date(now.getTime() - 60_000);
    const recent = await transaction.nominatimRequestLog.findMany({
      where: {
        providerKey: config.providerKey,
        requestedAt: { gt: windowStart },
      },
      orderBy: { requestedAt: "desc" },
      select: { requestedAt: true },
    });
    const requestTimes = recent.map(({ requestedAt }) => requestedAt);
    const nextAt = getNextNominatimRequestAt({
      now,
      recentRequestTimes: requestTimes,
      lastRequestAt: gate.lastRequestedAt,
      isPublicService: config.isPublicService,
      suspendedUntil: gate.suspendedUntil,
    });
    if (nextAt > now) return { nextAt };

    const requestLogId = randomUUID();
    await transaction.nominatimRequestGate.update({
      where: { id: 1 },
      data: { lastRequestedAt: now, updatedAt: now },
    });
    await transaction.nominatimRequestLog.create({
      data: {
        id: requestLogId,
        providerKey: config.providerKey,
        coordinateHash,
        status: NominatimRequestStatus.RESERVED,
        requestedAt: now,
      },
      select: { id: true },
    });
    return { requestLogId };
  });
}

export async function finishRequestLog(
  client: PrismaClient,
  requestLogId: string,
  input: {
    status: NominatimRequestStatus;
    httpStatus?: number | null;
    retryAfterUntil?: Date | null;
  },
): Promise<void> {
  await client.nominatimRequestLog.update({
    where: { id: requestLogId },
    data: {
      status: input.status,
      httpStatus: input.httpStatus ?? null,
      retryAfterUntil: input.retryAfterUntil ?? null,
      finishedAt: new Date(),
    },
    select: { id: true },
  });
}

export async function extendProviderSuspension(client: PrismaClient, until: Date): Promise<void> {
  await client.nominatimRequestGate.updateMany({
    where: { id: 1, OR: [{ suspendedUntil: null }, { suspendedUntil: { lt: until } }] },
    data: { suspendedUntil: until },
  });
}

async function rescheduleForRateLimit(
  client: PrismaClient,
  job: ClaimedJob,
  availableAt: Date,
): Promise<void> {
  await client.discoveryAreaDetectionJob.updateMany({
    where: { id: job.id, status: DiscoveryAreaDetectionJobStatus.PROCESSING, leaseToken: job.leaseToken },
    data: {
      status: DiscoveryAreaDetectionJobStatus.RETRY_WAIT,
      availableAt,
      leaseExpiresAt: null,
      leaseToken: null,
      lastErrorCode: "GLOBAL_RATE_LIMIT_WAIT",
    },
  });
}

async function storeCache(
  client: PrismaClient,
  config: NominatimConfig,
  coordinateHash: string,
  locality: NominatimLocality | null,
  fetchedAt: Date,
): Promise<void> {
  await client.nominatimGeocodeCache.upsert({
    where: {
      providerKey_coordinateHash: {
        providerKey: areaGeocodeCacheKey(config),
        coordinateHash,
      },
    },
    create: {
      id: randomUUID(),
      providerKey: areaGeocodeCacheKey(config),
      coordinateHash,
      result: locality ? (locality as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      noResult: locality === null,
      fetchedAt,
      expiresAt: new Date(fetchedAt.getTime() + NOMINATIM_CACHE_TTL_MS),
    },
    update: {
      result: locality ? (locality as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      noResult: locality === null,
      fetchedAt,
      expiresAt: new Date(fetchedAt.getTime() + NOMINATIM_CACHE_TTL_MS),
    },
  });
}

async function finishDetection(
  client: PrismaClient,
  job: ClaimedJob,
  coordinates: DiscoveryCoordinates,
  locality: NominatimLocality | null,
  provider: "CACHE" | "NOMINATIM",
): Promise<void> {
  await client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, job.discoveryId);
    const currentJob = await transaction.discoveryAreaDetectionJob.findUnique({
      where: { id: job.id },
      select: { status: true, leaseToken: true },
    });
    if (currentJob?.status !== DiscoveryAreaDetectionJobStatus.PROCESSING || currentJob.leaseToken !== job.leaseToken) return;

    const current = await transaction.discovery.findFirst({
      where: { id: job.discoveryId, deletedAt: null },
      select: {
        id: true,
        fid: true,
        areaId: true,
        areaAssignmentSource: true,
        areaAssignmentStatus: true,
        locationRevision: true,
      },
    });
    const currentCoordinates = (await readDiscoveryLocations(transaction, [job.discoveryId])).get(job.discoveryId) ?? null;
    if (!isCurrentAreaDetectionResult(job, current, currentCoordinates) ||
      coordinateFingerprint(coordinates) !== job.coordinateHash) {
      await transaction.discoveryAreaDetectionJob.update({
        where: { id: job.id },
        data: {
          status: DiscoveryAreaDetectionJobStatus.STALE,
          finishedAt: new Date(),
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: "DISCOVERY_LOCATION_CHANGED_DURING_PROCESSING",
        },
      });
      return;
    }

    if (!locality) {
      await recordVerificationNeeded(transaction, job, current, provider, "NO_ADDRESS_RESULT");
      await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
      return;
    }

    const area = await findOrCreateOsmArea(transaction, locality);
    if (!area) {
      await recordVerificationNeeded(transaction, job, current, provider, "OSM_AREA_ARCHIVED_WITHOUT_MERGE");
      await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
      return;
    }
    const rejected = await transaction.discoveryAreaSuggestion.findFirst({
      where: {
        discoveryId: current.id,
        coordinateHash: job.coordinateHash,
        locationRevision: job.locationRevision,
        areaId: area.id,
        status: DiscoveryAreaSuggestionStatus.REJECTED,
      },
      select: { id: true },
    });
    if (current.areaAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL && rejected && !job.ignoreRejectedSuggestion) {
      await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
      return;
    }

    if (!current.areaId || current.areaId === area.id || current.areaAssignmentSource !== DiscoveryAreaAssignmentSource.MANUAL) {
      const nextSource = current.areaId === area.id && current.areaAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL
        ? DiscoveryAreaAssignmentSource.MANUAL
        : DiscoveryAreaAssignmentSource.OSM;
      const oldStatus = current.areaAssignmentStatus;
      const status = DiscoveryAreaAssignmentStatus.VERIFIED;
      const changed = current.areaId !== area.id || current.areaAssignmentSource !== nextSource || oldStatus !== status;
      if (changed) {
        await transaction.discovery.update({
          where: { id: current.id },
          data: { areaId: area.id, areaAssignmentSource: nextSource, areaAssignmentStatus: status },
          select: { id: true },
        });
        await transaction.discoveryAreaAssignmentHistory.create({
          data: {
            discoveryId: current.id,
            previousAreaId: current.areaId,
            newAreaId: area.id,
            source: nextSource,
            status,
            action: current.areaId === area.id ? "OSM_AREA_CONFIRMED" : "OSM_AREA_ASSIGNED",
          },
          select: { id: true },
        });
        await transaction.auditLog.create({
          data: {
            action: "DISCOVERY_AREA_AUTO_ASSIGNED",
            entityType: "Discovery",
            entityId: current.id,
            entityLabel: `Discovery ${current.fid}`,
            oldValue: { areaId: current.areaId, status: oldStatus },
            newValue: { areaId: area.id, status, source: nextSource },
            metadata: { provider, coordinateHash: job.coordinateHash },
          },
          select: { id: true },
        });
      }
      await transaction.discoveryAreaSuggestion.updateMany({
        where: { discoveryId: current.id, status: DiscoveryAreaSuggestionStatus.PENDING },
        data: { status: DiscoveryAreaSuggestionStatus.SUPERSEDED, reviewedAt: new Date(), reviewReason: "Area assigned automatically from the current coordinates." },
      });
      await transaction.userNotification.updateMany({
        where: { discoveryId: current.id, readAt: null, type: { in: [AreaNotificationType.AREA_VERIFICATION_NEEDED, AreaNotificationType.AREA_DETECTION_FAILED, AreaNotificationType.OSM_SUGGESTION_AWAITING_APPROVAL] } },
        data: { readAt: new Date() },
      });
      await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
      return;
    }

    if (!rejected) {
      const suggestion = await transaction.discoveryAreaSuggestion.create({
        data: {
          discoveryId: current.id,
          areaId: area.id,
          jobId: job.id,
          coordinateHash: job.coordinateHash,
          locationRevision: job.locationRevision,
          status: DiscoveryAreaSuggestionStatus.PENDING,
        },
        select: { id: true },
      });
      if (current.areaAssignmentStatus !== DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION) {
        await transaction.discovery.update({
          where: { id: current.id },
          data: { areaAssignmentStatus: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION },
          select: { id: true },
        });
        await transaction.discoveryAreaAssignmentHistory.create({
          data: {
            discoveryId: current.id,
            previousAreaId: current.areaId,
            newAreaId: current.areaId,
            source: current.areaAssignmentSource,
            status: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION,
            action: "OSM_SUGGESTION_CREATED",
          },
          select: { id: true },
        });
      }
      await createAreaActionNotifications(transaction, {
        discoveryId: current.id,
        type: "OSM_SUGGESTION_AWAITING_APPROVAL",
        dedupeKey: `area-suggestion:${suggestion.id}`,
      });
      await transaction.auditLog.create({
        data: {
          action: "DISCOVERY_AREA_SUGGESTION_CREATED",
          entityType: "DiscoveryAreaSuggestion",
          entityId: suggestion.id,
          entityLabel: area.name,
          newValue: { discoveryId: current.id, suggestedAreaId: area.id, coordinateHash: job.coordinateHash },
          metadata: { provider },
        },
        select: { id: true },
      });
    }
    await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
  });
}

async function recordVerificationNeeded(
  transaction: Prisma.TransactionClient,
  job: ClaimedJob,
  current: { id: string; fid: number; areaId: string | null; areaAssignmentSource: DiscoveryAreaAssignmentSource | null; areaAssignmentStatus: DiscoveryAreaAssignmentStatus; locationRevision: number },
  provider: string,
  reason: string,
): Promise<void> {
  if (current.areaAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL && current.areaId) return;
  const statusChanged = current.areaAssignmentStatus !== DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION;
  if (statusChanged) {
    await transaction.discovery.update({
      where: { id: current.id },
      data: { areaAssignmentStatus: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION },
      select: { id: true },
    });
    await transaction.discoveryAreaAssignmentHistory.create({
      data: {
        discoveryId: current.id,
        previousAreaId: current.areaId,
        newAreaId: current.areaId,
        source: current.areaAssignmentSource,
        status: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION,
        action: "AREA_VERIFICATION_NEEDED",
        reason,
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        action: "DISCOVERY_AREA_VERIFICATION_NEEDED",
        entityType: "Discovery",
        entityId: current.id,
        entityLabel: `Discovery ${current.fid}`,
        oldValue: { areaId: current.areaId, status: current.areaAssignmentStatus },
        newValue: { areaId: current.areaId, status: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION },
        metadata: { provider, reason, coordinateHash: job.coordinateHash },
      },
      select: { id: true },
    });
  }
  await createAreaActionNotifications(transaction, {
    discoveryId: current.id,
    type: "AREA_VERIFICATION_NEEDED",
    dedupeKey: `area-verification:${current.id}:${current.locationRevision}`,
  });
}

async function finishNoLocality(
  client: PrismaClient,
  job: ClaimedJob,
  reason: string,
): Promise<void> {
  await client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, job.discoveryId);
    const current = await transaction.discovery.findFirst({
      where: { id: job.discoveryId, deletedAt: null },
      select: {
        id: true, fid: true, areaId: true, areaAssignmentSource: true,
        areaAssignmentStatus: true, locationRevision: true,
      },
    });
    if (current && current.locationRevision === job.locationRevision) {
      await recordVerificationNeeded(transaction, job, current, "LOCAL_VALIDATION", reason);
    }
    await finishJob(transaction, job, DiscoveryAreaDetectionJobStatus.SUCCEEDED, null);
  });
}

async function findOrCreateOsmArea(
  transaction: Prisma.TransactionClient,
  locality: NominatimLocality,
): Promise<Prisma.DiscoveryAreaGetPayload<object> | null> {
  const osmType = locality.osmType as OsmObjectType | null;
  const osmId = locality.osmId ? BigInt(locality.osmId) : null;
  const addressIdentityKey = localityIdentityKey(locality);
  const osmContext = { ...locality.context, addressIdentityKey };
  // Serialize catalogue creation (including slug allocation) across workers.
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt("8191003119")})`;
  const exact = osmType && osmId ? await transaction.discoveryArea.findFirst({ where: { osmType, osmId } }) : null;
  const existing = exact ?? await transaction.discoveryArea.findFirst({
    where: { OR: [
      { osmContext: { path: ["addressIdentityKey"], equals: addressIdentityKey } },
      { nameSource: DiscoveryAreaNameSource.OSM, name: { equals: locality.name, mode: "insensitive" },
        areaType: locality.localityType, geographicContext: locality.geographicContext || null },
    ] },
    orderBy: { createdAt: "asc" },
  });
  if (existing) {
    if (existing.mergedIntoId) {
      const visited = new Set<string>([existing.id]);
      let mergedIntoId: string | null = existing.mergedIntoId;
      let target: Awaited<ReturnType<typeof transaction.discoveryArea.findUnique>> = null;
      while (mergedIntoId) {
        if (visited.has(mergedIntoId)) return null;
        visited.add(mergedIntoId);
        target = await transaction.discoveryArea.findUnique({ where: { id: mergedIntoId } });
        if (!target) return null;
        mergedIntoId = target.mergedIntoId;
      }
      return target && target.isActive && !target.archivedAt ? target : null;
    }
    if (existing.archivedAt || !existing.isActive) return null;
    const update: Prisma.DiscoveryAreaUpdateInput = {
      areaType: locality.localityType,
      geographicContext: locality.geographicContext || null,
      osmContext,
      ...(!existing.osmType && !existing.osmId && osmType && osmId ? { osmType, osmId } : {}),
    };
    if (existing.nameSource === DiscoveryAreaNameSource.OSM) {
      update.name = locality.name;
      update.nameNe = locality.nameNe;
    }
    const metadataChanged = (!existing.osmType && !existing.osmId && Boolean(osmType && osmId)) || existing.areaType !== locality.localityType ||
      existing.geographicContext !== (locality.geographicContext || null) ||
      JSON.stringify(existing.osmContext ?? {}) !== JSON.stringify(osmContext) ||
      (existing.nameSource === DiscoveryAreaNameSource.OSM && (existing.name !== locality.name || existing.nameNe !== locality.nameNe));
    if (!metadataChanged) return existing;
    const updated = await transaction.discoveryArea.update({
      where: { id: existing.id },
      data: update,
    });
    await transaction.auditLog.create({
      data: {
        action: "DISCOVERY_AREA_OSM_METADATA_UPDATED",
        entityType: "DiscoveryArea",
        entityId: updated.id,
        entityLabel: updated.name,
        oldValue: { name: existing.name, nameNe: existing.nameNe, areaType: existing.areaType, geographicContext: existing.geographicContext },
        newValue: { name: updated.name, nameNe: updated.nameNe, areaType: updated.areaType, geographicContext: updated.geographicContext },
        metadata: { osmType, osmId: osmId?.toString() ?? null, addressIdentityKey },
      },
      select: { id: true },
    });
    return updated;
  }

  const slug = await uniqueAreaSlug(transaction, locality.name);
  const created = await transaction.discoveryArea.create({
    data: {
      name: locality.name,
      nameNe: locality.nameNe,
      slug,
      areaType: locality.localityType,
      geographicContext: locality.geographicContext || null,
      nameSource: DiscoveryAreaNameSource.OSM,
      reviewStatus: DiscoveryAreaReviewStatus.APPROVED,
      osmType,
      osmId,
      osmContext,
      parentId: null,
      isActive: true,
    },
  });
  await transaction.auditLog.create({
    data: {
      action: "DISCOVERY_AREA_OSM_CREATED",
      entityType: "DiscoveryArea",
      entityId: created.id,
      entityLabel: created.name,
      newValue: { name: created.name, nameNe: created.nameNe, areaType: created.areaType, geographicContext: created.geographicContext },
      metadata: { osmType, osmId: osmId?.toString() ?? null, addressIdentityKey },
    },
    select: { id: true },
  });
  return created;
}

async function uniqueAreaSlug(transaction: Prisma.TransactionClient, value: string): Promise<string> {
  const base = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-US")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "") || "area";
  let candidate = base;
  for (let suffix = 2; await transaction.discoveryArea.findUnique({ where: { slug: candidate }, select: { id: true } }); suffix += 1) {
    const tail = `-${suffix}`;
    candidate = `${base.slice(0, MAX_SLUG_LENGTH - tail.length)}${tail}`;
  }
  return candidate;
}

async function finishJob(
  transaction: Prisma.TransactionClient,
  job: ClaimedJob,
  status: DiscoveryAreaDetectionJobStatus,
  errorCode: string | null,
): Promise<void> {
  const changed = await transaction.discoveryAreaDetectionJob.updateMany({
    where: { id: job.id, status: DiscoveryAreaDetectionJobStatus.PROCESSING, leaseToken: job.leaseToken },
    data: {
      status,
      lastErrorCode: errorCode,
      finishedAt: new Date(),
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  if (changed.count && job.backfillRunId && status === DiscoveryAreaDetectionJobStatus.SUCCEEDED) {
    await transaction.areaBackfillRun.updateMany({ where: { id: job.backfillRunId }, data: { processedCount: { increment: 1 } } });
  }
}

async function markJobStale(client: PrismaClient, job: ClaimedJob, code: string): Promise<void> {
  const changed = await client.discoveryAreaDetectionJob.updateMany({
    where: { id: job.id, status: DiscoveryAreaDetectionJobStatus.PROCESSING, leaseToken: job.leaseToken },
    data: {
      status: DiscoveryAreaDetectionJobStatus.STALE,
      lastErrorCode: code,
      finishedAt: new Date(),
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  if (changed.count && job.backfillRunId) {
    await client.areaBackfillRun.updateMany({ where: { id: job.backfillRunId }, data: { processedCount: { increment: 1 } } });
  }
}

async function failOrRetryJob(client: PrismaClient, job: ClaimedJob, error: NominatimError): Promise<void> {
  const shouldRetry = error.code !== "CONFIGURATION" && job.attemptCount + 1 < AREA_DETECTION_MAX_ATTEMPTS;
  const now = new Date();
  const delay = AREA_DETECTION_RETRY_DELAYS_MS[job.attemptCount] ?? AREA_DETECTION_RETRY_DELAYS_MS.at(-1)!;
  const terminalStatus = DiscoveryAreaDetectionJobStatus.FAILED;
  await client.$transaction(async (transaction) => {
    const changed = await transaction.discoveryAreaDetectionJob.updateMany({
      where: { id: job.id, status: DiscoveryAreaDetectionJobStatus.PROCESSING, leaseToken: job.leaseToken },
      data: {
        status: shouldRetry ? DiscoveryAreaDetectionJobStatus.RETRY_WAIT : terminalStatus,
        attemptCount: { increment: 1 },
        availableAt: new Date(now.getTime() + delay),
        lastErrorCode: error.code,
        finishedAt: shouldRetry ? null : now,
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    if (!changed.count || shouldRetry) return;

    await acquireDiscoveryLifecycleLock(transaction, job.discoveryId);
    const current = await transaction.discovery.findFirst({
      where: { id: job.discoveryId, deletedAt: null },
      select: { id: true, fid: true, areaId: true, areaAssignmentSource: true, areaAssignmentStatus: true, locationRevision: true },
    });
    const currentCoordinates = current
      ? (await readDiscoveryLocations(transaction, [job.discoveryId])).get(job.discoveryId) ?? null
      : null;
    if (!isCurrentAreaDetectionResult(job, current, currentCoordinates)) {
      await transaction.discoveryAreaDetectionJob.updateMany({
        where: { id: job.id, status: terminalStatus },
        data: { status: DiscoveryAreaDetectionJobStatus.STALE, lastErrorCode: "DISCOVERY_LOCATION_CHANGED_BEFORE_FAILURE" },
      });
      if (job.backfillRunId) {
        await transaction.areaBackfillRun.updateMany({ where: { id: job.backfillRunId }, data: { processedCount: { increment: 1 } } });
      }
      return;
    }

    if (job.backfillRunId) {
      await transaction.areaBackfillRun.updateMany({ where: { id: job.backfillRunId }, data: { failedCount: { increment: 1 } } });
    }
    if (!current || current.areaAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL && current.areaId) return;
    await recordVerificationNeeded(transaction, job, current, "NOMINATIM", "DETECTION_RETRIES_EXHAUSTED");
    await createAreaActionNotifications(transaction, {
      discoveryId: current.id,
      type: AreaNotificationType.AREA_DETECTION_FAILED,
      dedupeKey: `area-detection-failed:${job.id}`,
    });
  });
}

function readCachedLocality(value: Prisma.JsonValue | null): NominatimLocality | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    !((record.osmType === null && record.osmId === null) ||
      ((record.osmType === "NODE" || record.osmType === "WAY" || record.osmType === "RELATION") &&
        typeof record.osmId === "string" && /^[1-9]\d{0,18}$/.test(record.osmId))) ||
    typeof record.name !== "string" || typeof record.localityType !== "string" ||
    typeof record.geographicContext !== "string" || record.countryCode !== "np" ||
    record.context === null || typeof record.context !== "object" || Array.isArray(record.context)
  ) return null;
  return record as unknown as NominatimLocality;
}

function toNominatimError(error: unknown): NominatimError {
  if (error instanceof NominatimError) return error;
  return new NominatimError("TEMPORARY_UNAVAILABLE", "Area detection could not complete.");
}

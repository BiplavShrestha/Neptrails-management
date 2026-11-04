import { randomUUID } from "node:crypto";

import {
  DiscoveryAreaDetectionJobStatus,
  DiscoveryAreaSuggestionStatus,
  type Prisma,
} from "@prisma/client";

import { coordinateFingerprint, type DiscoveryCoordinates } from "./nominatim";

export const AREA_DETECTION_LEASE_MS = 2 * 60 * 1_000;
export const AREA_DETECTION_MAX_ATTEMPTS = 4;
export const AREA_DETECTION_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000] as const;
export const NOMINATIM_RATE_GATE_LOCK_ID = BigInt("8191003117");

export type DetectionQueueResult = {
  jobId: string;
  created: boolean;
  coordinateHash: string;
};

export function isCurrentAreaDetectionResult<T extends { locationRevision: number }>(
  expected: { coordinateHash: string; locationRevision: number },
  discovery: T | null,
  coordinates: DiscoveryCoordinates | null,
): discovery is T {
  return Boolean(
    discovery && coordinates &&
    discovery.locationRevision === expected.locationRevision &&
    coordinateFingerprint(coordinates) === expected.coordinateHash,
  );
}

export async function queueAreaDetection(
  transaction: Prisma.TransactionClient,
  input: {
    discoveryId: string;
    coordinates: DiscoveryCoordinates;
    locationRevision: number;
    requestedById?: string | null;
    forceRefresh?: boolean;
    ignoreRejectedSuggestion?: boolean;
    backfillRunId?: string | null;
  },
): Promise<DetectionQueueResult> {
  const coordinateHash = coordinateFingerprint(input.coordinates);
  const active = await transaction.discoveryAreaDetectionJob.findFirst({
    where: {
      discoveryId: input.discoveryId,
      coordinateHash,
      locationRevision: input.locationRevision,
      status: {
        in: [
          DiscoveryAreaDetectionJobStatus.QUEUED,
          DiscoveryAreaDetectionJobStatus.PROCESSING,
          DiscoveryAreaDetectionJobStatus.RETRY_WAIT,
        ],
      },
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  if (active) return { jobId: active.id, created: false, coordinateHash };

  await transaction.discoveryAreaDetectionJob.updateMany({
    where: {
      discoveryId: input.discoveryId,
      status: {
        in: [
          DiscoveryAreaDetectionJobStatus.QUEUED,
          DiscoveryAreaDetectionJobStatus.RETRY_WAIT,
        ],
      },
    },
    data: {
      status: DiscoveryAreaDetectionJobStatus.CANCELLED,
      lastErrorCode: "SUPERSEDED_BY_NEWER_COORDINATES",
      finishedAt: new Date(),
      leaseExpiresAt: null,
    },
  });

  await transaction.discoveryAreaSuggestion.updateMany({
    where: {
      discoveryId: input.discoveryId,
      status: DiscoveryAreaSuggestionStatus.PENDING,
      locationRevision: { not: input.locationRevision },
    },
    data: {
      status: DiscoveryAreaSuggestionStatus.SUPERSEDED,
      reviewedAt: new Date(),
      reviewReason: "Coordinates changed after this suggestion was generated.",
    },
  });

  const jobId = randomUUID();
  await transaction.discoveryAreaDetectionJob.create({
    data: {
      id: jobId,
      discoveryId: input.discoveryId,
      coordinateHash,
      locationRevision: input.locationRevision,
      status: DiscoveryAreaDetectionJobStatus.QUEUED,
      requestedById: input.requestedById ?? null,
      forceRefresh: input.forceRefresh ?? false,
      ignoreRejectedSuggestion: input.ignoreRejectedSuggestion ?? false,
      backfillRunId: input.backfillRunId ?? null,
    },
    select: { id: true },
  });
  return { jobId, created: true, coordinateHash };
}

export async function createAreaActionNotifications(
  transaction: Prisma.TransactionClient,
  input: {
    discoveryId: string;
    type: "AREA_VERIFICATION_NEEDED" | "OSM_SUGGESTION_AWAITING_APPROVAL" | "AREA_DETECTION_FAILED";
    dedupeKey: string;
    requiredPermissions?: readonly string[];
  },
): Promise<number> {
  const requiredPermissions = input.requiredPermissions ?? ["DISCOVERY_VIEW", "DISCOVERY_EDIT"];
  const users = await transaction.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      userRoles: {
        where: { role: { isActive: true } },
        select: {
          role: {
            select: {
              rolePermissions: {
                select: { permission: { select: { key: true } } },
              },
            },
          },
        },
      },
    },
  });
  const recipients = users.filter((user) => {
    const assigned = new Set(
      user.userRoles.flatMap(({ role }) =>
        role.rolePermissions.map(({ permission }) => permission.key),
      ),
    );
    return requiredPermissions.every((permission) => assigned.has(permission));
  });
  if (recipients.length === 0) return 0;

  const created = await transaction.userNotification.createMany({
    data: recipients.map(({ id }) => ({
      id: randomUUID(),
      recipientId: id,
      type: input.type,
      dedupeKey: input.dedupeKey,
      discoveryId: input.discoveryId,
    })),
    skipDuplicates: true,
  });
  return created.count;
}

export function backfillEligibleFilter(): Prisma.DiscoveryWhereInput {
  return {
    deletedAt: null,
    areaId: null,
    OR: [
      { areaAssignmentSource: null },
      { areaAssignmentSource: { not: "MANUAL" } },
    ],
  };
}

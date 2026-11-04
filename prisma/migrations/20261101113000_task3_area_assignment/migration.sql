-- Task 3: auditable, asynchronous Area detection and review.
-- Discovery coordinates remain in the existing PostGIS geography column.

CREATE TYPE "DiscoveryAreaAssignmentStatus" AS ENUM (
  'DETECTING',
  'VERIFIED',
  'NEEDS_VERIFICATION',
  'UNASSIGNED'
);

CREATE TYPE "DiscoveryAreaAssignmentSource" AS ENUM ('OSM', 'MANUAL');
CREATE TYPE "DiscoveryAreaSuggestionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED');
CREATE TYPE "DiscoveryAreaReviewStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'CORRECTION_REQUIRED', 'ARCHIVED');
CREATE TYPE "DiscoveryAreaDetectionJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED', 'STALE', 'CANCELLED');
CREATE TYPE "DiscoveryAreaNameSource" AS ENUM ('MANUAL', 'OSM');
CREATE TYPE "AreaBackfillStatus" AS ENUM ('RUNNING', 'PAUSED', 'COMPLETED', 'FAILED');
CREATE TYPE "NominatimRequestStatus" AS ENUM ('RESERVED', 'SUCCESS', 'RETRYABLE_FAILURE', 'PERMANENT_FAILURE');
CREATE TYPE "AreaNotificationType" AS ENUM ('AREA_VERIFICATION_NEEDED', 'OSM_SUGGESTION_AWAITING_APPROVAL', 'AREA_DETECTION_FAILED');
CREATE TYPE "OsmObjectType" AS ENUM ('NODE', 'WAY', 'RELATION');

ALTER TABLE "DiscoveryArea"
  ADD COLUMN "nameNe" TEXT,
  ADD COLUMN "geographicContext" TEXT,
  ADD COLUMN "nameSource" "DiscoveryAreaNameSource" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "reviewStatus" "DiscoveryAreaReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedById" UUID,
  ADD COLUMN "createdById" UUID,
  ADD COLUMN "osmType" "OsmObjectType",
  ADD COLUMN "osmId" BIGINT,
  ADD COLUMN "osmContext" JSONB,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedById" UUID,
  ADD COLUMN "archiveReason" TEXT,
  ADD COLUMN "mergedIntoId" UUID;

-- Existing Areas are retained as usable, reviewed catalogue records.
UPDATE "DiscoveryArea"
SET "reviewStatus" = 'APPROVED'
WHERE "reviewStatus" = 'PENDING_REVIEW';

ALTER TABLE "Discovery"
  ADD COLUMN "areaAssignmentStatus" "DiscoveryAreaAssignmentStatus" NOT NULL DEFAULT 'UNASSIGNED',
  ADD COLUMN "areaAssignmentSource" "DiscoveryAreaAssignmentSource",
  ADD COLUMN "locationRevision" INTEGER NOT NULL DEFAULT 0;

-- Preserve all current direct assignments. They predate provenance tracking and
-- are treated as manual so future coordinate changes cannot silently replace them.
UPDATE "Discovery"
SET "areaAssignmentStatus" = CASE WHEN "areaId" IS NULL THEN 'UNASSIGNED'::"DiscoveryAreaAssignmentStatus" ELSE 'VERIFIED'::"DiscoveryAreaAssignmentStatus" END,
    "areaAssignmentSource" = CASE WHEN "areaId" IS NULL THEN NULL ELSE 'MANUAL'::"DiscoveryAreaAssignmentSource" END;

CREATE INDEX "DiscoveryArea_nameNe_idx" ON "DiscoveryArea"("nameNe");
CREATE INDEX "DiscoveryArea_reviewStatus_archivedAt_idx" ON "DiscoveryArea"("reviewStatus", "archivedAt");
CREATE INDEX "DiscoveryArea_mergedIntoId_idx" ON "DiscoveryArea"("mergedIntoId");
CREATE UNIQUE INDEX "DiscoveryArea_osm_identity_key" ON "DiscoveryArea"("osmType", "osmId");
CREATE INDEX "Discovery_areaAssignmentStatus_idx" ON "Discovery"("areaAssignmentStatus");

ALTER TABLE "DiscoveryArea"
  ADD CONSTRAINT "DiscoveryArea_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryArea_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryArea_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryArea_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DiscoveryAreaDetectionJob" (
  "id" UUID NOT NULL,
  "discoveryId" UUID NOT NULL,
  "coordinateHash" TEXT NOT NULL,
  "locationRevision" INTEGER NOT NULL,
  "status" "DiscoveryAreaDetectionJobStatus" NOT NULL DEFAULT 'QUEUED',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseExpiresAt" TIMESTAMP(3),
  "leaseToken" TEXT,
  "lastErrorCode" TEXT,
  "forceRefresh" BOOLEAN NOT NULL DEFAULT FALSE,
  "ignoreRejectedSuggestion" BOOLEAN NOT NULL DEFAULT FALSE,
  "requestedById" UUID,
  "backfillRunId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "DiscoveryAreaDetectionJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DiscoveryAreaDetectionJob_status_availableAt_createdAt_idx" ON "DiscoveryAreaDetectionJob"("status", "availableAt", "createdAt");
CREATE INDEX "DiscoveryAreaDetectionJob_discoveryId_createdAt_idx" ON "DiscoveryAreaDetectionJob"("discoveryId", "createdAt");
CREATE INDEX "DiscoveryAreaDetectionJob_coordinateHash_idx" ON "DiscoveryAreaDetectionJob"("coordinateHash");
CREATE INDEX "DiscoveryAreaDetectionJob_backfillRunId_idx" ON "DiscoveryAreaDetectionJob"("backfillRunId");

CREATE TABLE "DiscoveryAreaSuggestion" (
  "id" UUID NOT NULL,
  "discoveryId" UUID NOT NULL,
  "areaId" UUID NOT NULL,
  "jobId" UUID NOT NULL,
  "coordinateHash" TEXT NOT NULL,
  "locationRevision" INTEGER NOT NULL,
  "status" "DiscoveryAreaSuggestionStatus" NOT NULL DEFAULT 'PENDING',
  "suggestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" UUID,
  "reviewReason" TEXT,
  CONSTRAINT "DiscoveryAreaSuggestion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DiscoveryAreaSuggestion_jobId_key" ON "DiscoveryAreaSuggestion"("jobId");
CREATE INDEX "DiscoveryAreaSuggestion_discoveryId_status_suggestedAt_idx" ON "DiscoveryAreaSuggestion"("discoveryId", "status", "suggestedAt");
CREATE INDEX "DiscoveryAreaSuggestion_coordinateHash_status_idx" ON "DiscoveryAreaSuggestion"("coordinateHash", "status");
CREATE INDEX "DiscoveryAreaSuggestion_areaId_idx" ON "DiscoveryAreaSuggestion"("areaId");

CREATE TABLE "DiscoveryAreaAssignmentHistory" (
  "id" UUID NOT NULL,
  "discoveryId" UUID NOT NULL,
  "previousAreaId" UUID,
  "newAreaId" UUID,
  "source" "DiscoveryAreaAssignmentSource",
  "status" "DiscoveryAreaAssignmentStatus" NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "actorId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DiscoveryAreaAssignmentHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DiscoveryAreaAssignmentHistory_discoveryId_createdAt_idx" ON "DiscoveryAreaAssignmentHistory"("discoveryId", "createdAt");
CREATE INDEX "DiscoveryAreaAssignmentHistory_previousAreaId_idx" ON "DiscoveryAreaAssignmentHistory"("previousAreaId");
CREATE INDEX "DiscoveryAreaAssignmentHistory_newAreaId_idx" ON "DiscoveryAreaAssignmentHistory"("newAreaId");

CREATE TABLE "DiscoveryAreaMerge" (
  "id" UUID NOT NULL,
  "sourceAreaId" UUID NOT NULL,
  "targetAreaId" UUID NOT NULL,
  "actorId" UUID,
  "reason" TEXT NOT NULL,
  "discoveryCount" INTEGER NOT NULL,
  "childAreaCount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DiscoveryAreaMerge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DiscoveryAreaMerge_sourceAreaId_createdAt_idx" ON "DiscoveryAreaMerge"("sourceAreaId", "createdAt");
CREATE INDEX "DiscoveryAreaMerge_targetAreaId_createdAt_idx" ON "DiscoveryAreaMerge"("targetAreaId", "createdAt");

CREATE TABLE "NominatimGeocodeCache" (
  "id" UUID NOT NULL,
  "providerKey" TEXT NOT NULL,
  "coordinateHash" TEXT NOT NULL,
  "result" JSONB,
  "noResult" BOOLEAN NOT NULL DEFAULT FALSE,
  "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NominatimGeocodeCache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NominatimGeocodeCache_provider_coordinate_key" ON "NominatimGeocodeCache"("providerKey", "coordinateHash");
CREATE INDEX "NominatimGeocodeCache_expiresAt_idx" ON "NominatimGeocodeCache"("expiresAt");

CREATE TABLE "NominatimRequestGate" (
  "id" SMALLINT NOT NULL DEFAULT 1,
  "lastRequestedAt" TIMESTAMP(3),
  "suspendedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NominatimRequestGate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NominatimRequestGate_singleton_id_check" CHECK ("id" = 1)
);

INSERT INTO "NominatimRequestGate" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP);

CREATE TABLE "NominatimRequestLog" (
  "id" UUID NOT NULL,
  "providerKey" TEXT NOT NULL,
  "coordinateHash" TEXT NOT NULL,
  "status" "NominatimRequestStatus" NOT NULL DEFAULT 'RESERVED',
  "httpStatus" INTEGER,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "retryAfterUntil" TIMESTAMP(3),
  CONSTRAINT "NominatimRequestLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NominatimRequestLog_requestedAt_idx" ON "NominatimRequestLog"("requestedAt");
CREATE INDEX "NominatimRequestLog_retryAfterUntil_idx" ON "NominatimRequestLog"("retryAfterUntil");

CREATE TABLE "AreaBackfillRun" (
  "id" UUID NOT NULL,
  "status" "AreaBackfillStatus" NOT NULL DEFAULT 'RUNNING',
  "startedById" UUID,
  "totalEligible" INTEGER NOT NULL,
  "maxFid" INTEGER NOT NULL,
  "scannedCount" INTEGER NOT NULL DEFAULT 0,
  "queuedCount" INTEGER NOT NULL DEFAULT 0,
  "processedCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "cursorFid" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "finishedAt" TIMESTAMP(3),
  "failureCode" TEXT,
  CONSTRAINT "AreaBackfillRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AreaBackfillRun_singleton_idx" ON "AreaBackfillRun" ((1));
CREATE INDEX "AreaBackfillRun_status_createdAt_idx" ON "AreaBackfillRun"("status", "createdAt");

CREATE TABLE "UserNotification" (
  "id" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "type" "AreaNotificationType" NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "discoveryId" UUID NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserNotification_recipient_dedupe_key" ON "UserNotification"("recipientId", "dedupeKey");
CREATE INDEX "UserNotification_recipient_readAt_createdAt_idx" ON "UserNotification"("recipientId", "readAt", "createdAt");

ALTER TABLE "DiscoveryAreaDetectionJob"
  ADD CONSTRAINT "DiscoveryAreaDetectionJob_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaDetectionJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DiscoveryAreaSuggestion"
  ADD CONSTRAINT "DiscoveryAreaSuggestion_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaSuggestion_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaSuggestion_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "DiscoveryAreaDetectionJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaSuggestion_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DiscoveryAreaAssignmentHistory"
  ADD CONSTRAINT "DiscoveryAreaAssignmentHistory_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaAssignmentHistory_previousAreaId_fkey" FOREIGN KEY ("previousAreaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaAssignmentHistory_newAreaId_fkey" FOREIGN KEY ("newAreaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaAssignmentHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DiscoveryAreaMerge"
  ADD CONSTRAINT "DiscoveryAreaMerge_sourceAreaId_fkey" FOREIGN KEY ("sourceAreaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaMerge_targetAreaId_fkey" FOREIGN KEY ("targetAreaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscoveryAreaMerge_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AreaBackfillRun"
  ADD CONSTRAINT "AreaBackfillRun_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DiscoveryAreaDetectionJob"
  ADD CONSTRAINT "DiscoveryAreaDetectionJob_backfillRunId_fkey" FOREIGN KEY ("backfillRunId") REFERENCES "AreaBackfillRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "UserNotification"
  ADD CONSTRAINT "UserNotification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "UserNotification_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

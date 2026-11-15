-- EnableExtension
CREATE EXTENSION IF NOT EXISTS postgis;

-- CreateEnum
CREATE TYPE "DiscoveryStatus" AS ENUM ('DISCOVERED', 'VERIFIED', 'PUBLISHED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'OWNERSHIP_REQUESTED', 'OWNERSHIP_TAKEN', 'ONBOARDING', 'LISTED', 'BOOKABLE', 'NOT_INTERESTED', 'UNREACHABLE', 'REMOVAL_REQUESTED', 'REMOVED', 'INVALID', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "DiscoveryTaskStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VerificationResult" AS ENUM ('VERIFIED', 'FAILED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "DiscoveryClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CustomRelationType" AS ENUM ('ONE_TO_ONE', 'ONE_TO_MANY', 'MANY_TO_ONE', 'MANY_TO_MANY');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRole" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "assignedById" UUID,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "permissionId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryType" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveryType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryArea" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "areaType" TEXT,
    "description" TEXT,
    "parentId" UUID,
    "location" geography(Point, 4326),
    "boundary" geometry(MultiPolygon, 4326),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveryArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Discovery" (
    "id" UUID NOT NULL,
    "finalpoint_fid" TEXT,
    "name" TEXT,
    "propertyName" TEXT,
    "typeId" UUID,
    "phone" TEXT,
    "address" TEXT,
    "details" TEXT,
    "areaId" UUID,
    "locationCoordinate" geography(Point, 4326),
    "photos" JSONB,
    "discoveryListingImages" JSONB,
    "informationImages" JSONB,
    "status" "DiscoveryStatus" NOT NULL DEFAULT 'DISCOVERED',
    "ownerName" TEXT,
    "ownerPhone" TEXT,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "Discovery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoverySource" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "externalReference" TEXT,
    "collectedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoverySource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactLog" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "contactedAt" TIMESTAMP(3) NOT NULL,
    "contactMode" TEXT NOT NULL,
    "attemptState" TEXT,
    "outcome" TEXT,
    "purpose" TEXT,
    "details" TEXT,
    "statusHistoryId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryTask" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "taskType" TEXT,
    "assignedToId" UUID,
    "createdById" UUID,
    "dueAt" TIMESTAMP(3),
    "status" "DiscoveryTaskStatus" NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMP(3),
    "completionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "DiscoveryTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryStatusHistory" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "previousStatus" "DiscoveryStatus",
    "newStatus" "DiscoveryStatus" NOT NULL,
    "reason" TEXT,
    "changedById" UUID,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscoveryStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryVerification" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "verificationType" TEXT NOT NULL,
    "result" "VerificationResult" NOT NULL,
    "notes" TEXT,
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveryVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryClaim" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "requestedOwnerName" TEXT NOT NULL,
    "requestedOwnerPhone" TEXT,
    "requestedOwnerEmail" TEXT,
    "requestedOwnerRole" TEXT,
    "claimStatus" "DiscoveryClaimStatus" NOT NULL DEFAULT 'PENDING',
    "requestNotes" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "rejectionReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveryClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryNote" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "noteType" TEXT,
    "content" TEXT NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "DiscoveryNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "entityLabel" TEXT,
    "oldValue" JSONB,
    "newValue" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeletionGroup" (
    "id" UUID NOT NULL,
    "groupType" TEXT NOT NULL,
    "description" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredById" UUID,
    "restoredAt" TIMESTAMP(3),

    CONSTRAINT "DeletionGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeletionRecord" (
    "id" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "displayName" TEXT,
    "deletionGroupId" UUID,
    "deletedById" UUID,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purgeAfter" TIMESTAMP(3) NOT NULL,
    "restoredById" UUID,
    "restoredAt" TIMESTAMP(3),
    "permanentlyDeletedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeletionRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomTable" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "configuration" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "CustomTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomField" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "fieldType" TEXT NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "isUnique" BOOLEAN NOT NULL DEFAULT false,
    "isSearchable" BOOLEAN NOT NULL DEFAULT false,
    "isFilterable" BOOLEAN NOT NULL DEFAULT false,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "defaultValue" JSONB,
    "configuration" JSONB,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "CustomField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomRecord" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "data" JSONB NOT NULL,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "CustomRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomRelation" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sourceTableId" UUID NOT NULL,
    "targetTableId" UUID NOT NULL,
    "relationType" "CustomRelationType" NOT NULL,
    "sourceLabel" TEXT,
    "targetLabel" TEXT,
    "description" TEXT,
    "configuration" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "CustomRelation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomRelationValue" (
    "id" UUID NOT NULL,
    "relationId" UUID NOT NULL,
    "sourceRecordId" UUID NOT NULL,
    "targetRecordId" UUID NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "purgeAfter" TIMESTAMP(3),

    CONSTRAINT "CustomRelationValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_isActive_idx" ON "User"("isActive");

-- CreateIndex
CREATE INDEX "User_lastLoginAt_idx" ON "User"("lastLoginAt");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Session_revokedAt_idx" ON "Session"("revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");

-- CreateIndex
CREATE INDEX "Role_isActive_idx" ON "Role"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_key_key" ON "Permission"("key");

-- CreateIndex
CREATE INDEX "UserRole_userId_idx" ON "UserRole"("userId");

-- CreateIndex
CREATE INDEX "UserRole_roleId_idx" ON "UserRole"("roleId");

-- CreateIndex
CREATE INDEX "UserRole_assignedById_idx" ON "UserRole"("assignedById");

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_userId_roleId_key" ON "UserRole"("userId", "roleId");

-- CreateIndex
CREATE INDEX "RolePermission_roleId_idx" ON "RolePermission"("roleId");

-- CreateIndex
CREATE INDEX "RolePermission_permissionId_idx" ON "RolePermission"("permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_roleId_permissionId_key" ON "RolePermission"("roleId", "permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryType_slug_key" ON "DiscoveryType"("slug");

-- CreateIndex
CREATE INDEX "DiscoveryType_name_idx" ON "DiscoveryType"("name");

-- CreateIndex
CREATE INDEX "DiscoveryType_isActive_idx" ON "DiscoveryType"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryArea_slug_key" ON "DiscoveryArea"("slug");

-- CreateIndex
CREATE INDEX "DiscoveryArea_name_idx" ON "DiscoveryArea"("name");

-- CreateIndex
CREATE INDEX "DiscoveryArea_areaType_idx" ON "DiscoveryArea"("areaType");

-- CreateIndex
CREATE INDEX "DiscoveryArea_parentId_idx" ON "DiscoveryArea"("parentId");

-- CreateIndex
CREATE INDEX "DiscoveryArea_isActive_idx" ON "DiscoveryArea"("isActive");

-- CreateSpatialIndex
CREATE INDEX "discovery_area_location_gix" ON "DiscoveryArea" USING GIST ("location");

-- CreateSpatialIndex
CREATE INDEX "discovery_area_boundary_gix" ON "DiscoveryArea" USING GIST ("boundary");

-- CreateIndex
CREATE INDEX "Discovery_finalpoint_fid_idx" ON "Discovery"("finalpoint_fid");

-- CreateIndex
CREATE INDEX "Discovery_propertyName_idx" ON "Discovery"("propertyName");

-- CreateIndex
CREATE INDEX "Discovery_phone_idx" ON "Discovery"("phone");

-- CreateIndex
CREATE INDEX "Discovery_typeId_idx" ON "Discovery"("typeId");

-- CreateIndex
CREATE INDEX "Discovery_areaId_idx" ON "Discovery"("areaId");

-- CreateIndex
CREATE INDEX "Discovery_status_idx" ON "Discovery"("status");

-- CreateIndex
CREATE INDEX "Discovery_deletedAt_idx" ON "Discovery"("deletedAt");

-- CreateIndex
CREATE INDEX "Discovery_purgeAfter_idx" ON "Discovery"("purgeAfter");

-- CreateIndex
CREATE INDEX "Discovery_areaId_typeId_idx" ON "Discovery"("areaId", "typeId");

-- CreateIndex
CREATE INDEX "Discovery_areaId_typeId_status_idx" ON "Discovery"("areaId", "typeId", "status");

-- CreateSpatialIndex
CREATE INDEX "discovery_location_coordinate_gix" ON "Discovery" USING GIST ("locationCoordinate");

-- CreateIndex
CREATE INDEX "DiscoverySource_discoveryId_idx" ON "DiscoverySource"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoverySource_sourceType_idx" ON "DiscoverySource"("sourceType");

-- CreateIndex
CREATE INDEX "DiscoverySource_collectedAt_idx" ON "DiscoverySource"("collectedAt");

-- CreateIndex
CREATE INDEX "DiscoverySource_createdById_idx" ON "DiscoverySource"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "ContactLog_statusHistoryId_key" ON "ContactLog"("statusHistoryId");

-- CreateIndex
CREATE INDEX "ContactLog_discoveryId_idx" ON "ContactLog"("discoveryId");

-- CreateIndex
CREATE INDEX "ContactLog_contactedAt_idx" ON "ContactLog"("contactedAt");

-- CreateIndex
CREATE INDEX "ContactLog_contactMode_idx" ON "ContactLog"("contactMode");

-- CreateIndex
CREATE INDEX "ContactLog_attemptState_idx" ON "ContactLog"("attemptState");

-- CreateIndex
CREATE INDEX "ContactLog_outcome_idx" ON "ContactLog"("outcome");

-- CreateIndex
CREATE INDEX "ContactLog_createdById_idx" ON "ContactLog"("createdById");

-- CreateIndex
CREATE INDEX "DiscoveryTask_discoveryId_idx" ON "DiscoveryTask"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoveryTask_assignedToId_idx" ON "DiscoveryTask"("assignedToId");

-- CreateIndex
CREATE INDEX "DiscoveryTask_createdById_idx" ON "DiscoveryTask"("createdById");

-- CreateIndex
CREATE INDEX "DiscoveryTask_status_idx" ON "DiscoveryTask"("status");

-- CreateIndex
CREATE INDEX "DiscoveryTask_dueAt_idx" ON "DiscoveryTask"("dueAt");

-- CreateIndex
CREATE INDEX "DiscoveryTask_deletedAt_idx" ON "DiscoveryTask"("deletedAt");

-- CreateIndex
CREATE INDEX "DiscoveryTask_purgeAfter_idx" ON "DiscoveryTask"("purgeAfter");

-- CreateIndex
CREATE INDEX "DiscoveryTask_assignedToId_status_idx" ON "DiscoveryTask"("assignedToId", "status");

-- CreateIndex
CREATE INDEX "DiscoveryTask_status_dueAt_idx" ON "DiscoveryTask"("status", "dueAt");

-- CreateIndex
CREATE INDEX "DiscoveryStatusHistory_discoveryId_idx" ON "DiscoveryStatusHistory"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoveryStatusHistory_newStatus_idx" ON "DiscoveryStatusHistory"("newStatus");

-- CreateIndex
CREATE INDEX "DiscoveryStatusHistory_changedById_idx" ON "DiscoveryStatusHistory"("changedById");

-- CreateIndex
CREATE INDEX "DiscoveryStatusHistory_changedAt_idx" ON "DiscoveryStatusHistory"("changedAt");

-- CreateIndex
CREATE INDEX "DiscoveryStatusHistory_discoveryId_changedAt_idx" ON "DiscoveryStatusHistory"("discoveryId", "changedAt");

-- CreateIndex
CREATE INDEX "DiscoveryVerification_discoveryId_idx" ON "DiscoveryVerification"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoveryVerification_verificationType_idx" ON "DiscoveryVerification"("verificationType");

-- CreateIndex
CREATE INDEX "DiscoveryVerification_result_idx" ON "DiscoveryVerification"("result");

-- CreateIndex
CREATE INDEX "DiscoveryVerification_verifiedById_idx" ON "DiscoveryVerification"("verifiedById");

-- CreateIndex
CREATE INDEX "DiscoveryVerification_verifiedAt_idx" ON "DiscoveryVerification"("verifiedAt");

-- CreateIndex
CREATE INDEX "DiscoveryClaim_discoveryId_idx" ON "DiscoveryClaim"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoveryClaim_claimStatus_idx" ON "DiscoveryClaim"("claimStatus");

-- CreateIndex
CREATE INDEX "DiscoveryClaim_requestedAt_idx" ON "DiscoveryClaim"("requestedAt");

-- CreateIndex
CREATE INDEX "DiscoveryClaim_reviewedById_idx" ON "DiscoveryClaim"("reviewedById");

-- CreateIndex
CREATE INDEX "DiscoveryClaim_createdById_idx" ON "DiscoveryClaim"("createdById");

-- CreateIndex
CREATE INDEX "DiscoveryNote_discoveryId_idx" ON "DiscoveryNote"("discoveryId");

-- CreateIndex
CREATE INDEX "DiscoveryNote_noteType_idx" ON "DiscoveryNote"("noteType");

-- CreateIndex
CREATE INDEX "DiscoveryNote_createdById_idx" ON "DiscoveryNote"("createdById");

-- CreateIndex
CREATE INDEX "DiscoveryNote_deletedAt_idx" ON "DiscoveryNote"("deletedAt");

-- CreateIndex
CREATE INDEX "DiscoveryNote_purgeAfter_idx" ON "DiscoveryNote"("purgeAfter");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_idx" ON "AuditLog"("entityType");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "DeletionGroup_groupType_idx" ON "DeletionGroup"("groupType");

-- CreateIndex
CREATE INDEX "DeletionGroup_createdById_idx" ON "DeletionGroup"("createdById");

-- CreateIndex
CREATE INDEX "DeletionGroup_createdAt_idx" ON "DeletionGroup"("createdAt");

-- CreateIndex
CREATE INDEX "DeletionGroup_restoredAt_idx" ON "DeletionGroup"("restoredAt");

-- CreateIndex
CREATE INDEX "DeletionRecord_entityType_idx" ON "DeletionRecord"("entityType");

-- CreateIndex
CREATE INDEX "DeletionRecord_entityId_idx" ON "DeletionRecord"("entityId");

-- CreateIndex
CREATE INDEX "DeletionRecord_entityType_entityId_idx" ON "DeletionRecord"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "DeletionRecord_deletionGroupId_idx" ON "DeletionRecord"("deletionGroupId");

-- CreateIndex
CREATE INDEX "DeletionRecord_deletedById_idx" ON "DeletionRecord"("deletedById");

-- CreateIndex
CREATE INDEX "DeletionRecord_deletedAt_idx" ON "DeletionRecord"("deletedAt");

-- CreateIndex
CREATE INDEX "DeletionRecord_purgeAfter_idx" ON "DeletionRecord"("purgeAfter");

-- CreateIndex
CREATE INDEX "DeletionRecord_restoredAt_idx" ON "DeletionRecord"("restoredAt");

-- CreateIndex
CREATE INDEX "DeletionRecord_permanentlyDeletedAt_idx" ON "DeletionRecord"("permanentlyDeletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomTable_slug_key" ON "CustomTable"("slug");

-- CreateIndex
CREATE INDEX "CustomTable_name_idx" ON "CustomTable"("name");

-- CreateIndex
CREATE INDEX "CustomTable_isActive_idx" ON "CustomTable"("isActive");

-- CreateIndex
CREATE INDEX "CustomTable_createdById_idx" ON "CustomTable"("createdById");

-- CreateIndex
CREATE INDEX "CustomTable_deletedAt_idx" ON "CustomTable"("deletedAt");

-- CreateIndex
CREATE INDEX "CustomTable_purgeAfter_idx" ON "CustomTable"("purgeAfter");

-- CreateIndex
CREATE INDEX "CustomField_tableId_idx" ON "CustomField"("tableId");

-- CreateIndex
CREATE INDEX "CustomField_fieldType_idx" ON "CustomField"("fieldType");

-- CreateIndex
CREATE INDEX "CustomField_isSearchable_idx" ON "CustomField"("isSearchable");

-- CreateIndex
CREATE INDEX "CustomField_isFilterable_idx" ON "CustomField"("isFilterable");

-- CreateIndex
CREATE INDEX "CustomField_deletedAt_idx" ON "CustomField"("deletedAt");

-- CreateIndex
CREATE INDEX "CustomField_purgeAfter_idx" ON "CustomField"("purgeAfter");

-- CreateIndex
CREATE UNIQUE INDEX "CustomField_tableId_key_key" ON "CustomField"("tableId", "key");

-- CreateIndex
CREATE INDEX "CustomRecord_tableId_idx" ON "CustomRecord"("tableId");

-- CreateIndex
CREATE INDEX "CustomRecord_createdById_idx" ON "CustomRecord"("createdById");

-- CreateIndex
CREATE INDEX "CustomRecord_deletedAt_idx" ON "CustomRecord"("deletedAt");

-- CreateIndex
CREATE INDEX "CustomRecord_purgeAfter_idx" ON "CustomRecord"("purgeAfter");

-- CreateIndex
CREATE INDEX "CustomRelation_sourceTableId_idx" ON "CustomRelation"("sourceTableId");

-- CreateIndex
CREATE INDEX "CustomRelation_targetTableId_idx" ON "CustomRelation"("targetTableId");

-- CreateIndex
CREATE INDEX "CustomRelation_relationType_idx" ON "CustomRelation"("relationType");

-- CreateIndex
CREATE INDEX "CustomRelation_isActive_idx" ON "CustomRelation"("isActive");

-- CreateIndex
CREATE INDEX "CustomRelation_deletedAt_idx" ON "CustomRelation"("deletedAt");

-- CreateIndex
CREATE INDEX "CustomRelation_purgeAfter_idx" ON "CustomRelation"("purgeAfter");

-- CreateIndex
CREATE INDEX "CustomRelationValue_relationId_idx" ON "CustomRelationValue"("relationId");

-- CreateIndex
CREATE INDEX "CustomRelationValue_sourceRecordId_idx" ON "CustomRelationValue"("sourceRecordId");

-- CreateIndex
CREATE INDEX "CustomRelationValue_targetRecordId_idx" ON "CustomRelationValue"("targetRecordId");

-- CreateIndex
CREATE INDEX "CustomRelationValue_createdById_idx" ON "CustomRelationValue"("createdById");

-- CreateIndex
CREATE INDEX "CustomRelationValue_deletedAt_idx" ON "CustomRelationValue"("deletedAt");

-- CreateIndex
CREATE INDEX "CustomRelationValue_purgeAfter_idx" ON "CustomRelationValue"("purgeAfter");

-- CreateIndex
CREATE UNIQUE INDEX "CustomRelationValue_relationId_sourceRecordId_targetRecordI_key" ON "CustomRelationValue"("relationId", "sourceRecordId", "targetRecordId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryArea" ADD CONSTRAINT "DiscoveryArea_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discovery" ADD CONSTRAINT "Discovery_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "DiscoveryType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discovery" ADD CONSTRAINT "Discovery_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "DiscoveryArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discovery" ADD CONSTRAINT "Discovery_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discovery" ADD CONSTRAINT "Discovery_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discovery" ADD CONSTRAINT "Discovery_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoverySource" ADD CONSTRAINT "DiscoverySource_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoverySource" ADD CONSTRAINT "DiscoverySource_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactLog" ADD CONSTRAINT "ContactLog_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactLog" ADD CONSTRAINT "ContactLog_statusHistoryId_fkey" FOREIGN KEY ("statusHistoryId") REFERENCES "DiscoveryStatusHistory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactLog" ADD CONSTRAINT "ContactLog_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryTask" ADD CONSTRAINT "DiscoveryTask_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryTask" ADD CONSTRAINT "DiscoveryTask_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryTask" ADD CONSTRAINT "DiscoveryTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryTask" ADD CONSTRAINT "DiscoveryTask_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryStatusHistory" ADD CONSTRAINT "DiscoveryStatusHistory_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryStatusHistory" ADD CONSTRAINT "DiscoveryStatusHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryVerification" ADD CONSTRAINT "DiscoveryVerification_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryVerification" ADD CONSTRAINT "DiscoveryVerification_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryClaim" ADD CONSTRAINT "DiscoveryClaim_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryClaim" ADD CONSTRAINT "DiscoveryClaim_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryClaim" ADD CONSTRAINT "DiscoveryClaim_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryNote" ADD CONSTRAINT "DiscoveryNote_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryNote" ADD CONSTRAINT "DiscoveryNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryNote" ADD CONSTRAINT "DiscoveryNote_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryNote" ADD CONSTRAINT "DiscoveryNote_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletionGroup" ADD CONSTRAINT "DeletionGroup_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletionGroup" ADD CONSTRAINT "DeletionGroup_restoredById_fkey" FOREIGN KEY ("restoredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletionRecord" ADD CONSTRAINT "DeletionRecord_deletionGroupId_fkey" FOREIGN KEY ("deletionGroupId") REFERENCES "DeletionGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletionRecord" ADD CONSTRAINT "DeletionRecord_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeletionRecord" ADD CONSTRAINT "DeletionRecord_restoredById_fkey" FOREIGN KEY ("restoredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomTable" ADD CONSTRAINT "CustomTable_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomTable" ADD CONSTRAINT "CustomTable_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomTable" ADD CONSTRAINT "CustomTable_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomField" ADD CONSTRAINT "CustomField_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "CustomTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomField" ADD CONSTRAINT "CustomField_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomField" ADD CONSTRAINT "CustomField_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomField" ADD CONSTRAINT "CustomField_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRecord" ADD CONSTRAINT "CustomRecord_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "CustomTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRecord" ADD CONSTRAINT "CustomRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRecord" ADD CONSTRAINT "CustomRecord_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRecord" ADD CONSTRAINT "CustomRecord_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelation" ADD CONSTRAINT "CustomRelation_sourceTableId_fkey" FOREIGN KEY ("sourceTableId") REFERENCES "CustomTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelation" ADD CONSTRAINT "CustomRelation_targetTableId_fkey" FOREIGN KEY ("targetTableId") REFERENCES "CustomTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelation" ADD CONSTRAINT "CustomRelation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelation" ADD CONSTRAINT "CustomRelation_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelation" ADD CONSTRAINT "CustomRelation_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelationValue" ADD CONSTRAINT "CustomRelationValue_relationId_fkey" FOREIGN KEY ("relationId") REFERENCES "CustomRelation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelationValue" ADD CONSTRAINT "CustomRelationValue_sourceRecordId_fkey" FOREIGN KEY ("sourceRecordId") REFERENCES "CustomRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelationValue" ADD CONSTRAINT "CustomRelationValue_targetRecordId_fkey" FOREIGN KEY ("targetRecordId") REFERENCES "CustomRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelationValue" ADD CONSTRAINT "CustomRelationValue_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRelationValue" ADD CONSTRAINT "CustomRelationValue_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

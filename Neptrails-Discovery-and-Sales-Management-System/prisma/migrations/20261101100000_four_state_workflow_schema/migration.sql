-- CreateEnum
CREATE TYPE "WorkflowMigrationState" AS ENUM ('PENDING', 'AUTOMATIC', 'REVIEWED', 'EXCLUDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DiscoveryStatus" ADD VALUE 'VERIFICATION_CONTACT';
ALTER TYPE "DiscoveryStatus" ADD VALUE 'OWNERSHIP_CLAIM';
ALTER TYPE "DiscoveryStatus" ADD VALUE 'MAKING_BOOKABLE';

-- AlterTable
ALTER TABLE "ContactLog" ADD COLUMN     "behaviourStatus" TEXT;

-- CreateTable
CREATE TABLE "DiscoveryWorkflowMigration" (
    "discoveryId" UUID NOT NULL,
    "originalStatus" "DiscoveryStatus" NOT NULL,
    "state" "WorkflowMigrationState" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "migratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscoveryWorkflowMigration_pkey" PRIMARY KEY ("discoveryId")
);

-- CreateTable
CREATE TABLE "DiscoveryWorkflowMigrationDecision" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "DiscoveryStatus" NOT NULL,
    "newStatus" "DiscoveryStatus" NOT NULL,
    "reason" TEXT,
    "reviewerId" UUID,
    "reviewerName" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscoveryWorkflowMigrationDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiscoveryWorkflowMigration_state_originalStatus_idx" ON "DiscoveryWorkflowMigration"("state", "originalStatus");

-- CreateIndex
CREATE INDEX "DiscoveryWorkflowMigrationDecision_decidedAt_idx" ON "DiscoveryWorkflowMigrationDecision"("decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryWorkflowMigrationDecision_discoveryId_version_key" ON "DiscoveryWorkflowMigrationDecision"("discoveryId", "version");

-- CreateIndex
CREATE INDEX "ContactLog_discoveryId_contactedAt_createdAt_idx" ON "ContactLog"("discoveryId", "contactedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "DiscoveryWorkflowMigration" ADD CONSTRAINT "DiscoveryWorkflowMigration_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryWorkflowMigrationDecision" ADD CONSTRAINT "DiscoveryWorkflowMigrationDecision_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "DiscoveryWorkflowMigration"("discoveryId") ON DELETE RESTRICT ON UPDATE CASCADE;


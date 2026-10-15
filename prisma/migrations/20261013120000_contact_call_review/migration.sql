-- Additive call review storage. Existing Discovery/source values are untouched.
-- CreateTable
CREATE TABLE "ContactCall" (
    "id" UUID NOT NULL,
    "discoveryId" UUID NOT NULL,
    "calledAt" TIMESTAMP(3) NOT NULL,
    "contactName" TEXT,
    "direction" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "audioMime" TEXT NOT NULL,
    "audioBytes" INTEGER NOT NULL,
    "audioSha256" TEXT NOT NULL,
    "consentNote" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactCallTranscript" (
    "id" UUID NOT NULL,
    "callId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'MANUAL_AI',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactCallTranscript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactCallExtraction" (
    "id" UUID NOT NULL,
    "transcriptId" UUID NOT NULL,
    "result" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactCallExtraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactCallChangeSet" (
    "id" UUID NOT NULL,
    "extractionId" UUID NOT NULL,
    "decisions" JSONB NOT NULL,
    "changes" JSONB NOT NULL,
    "beforePhoneContacts" JSONB,
    "afterDiscoveryVersion" TIMESTAMP(3) NOT NULL,
    "appliedById" UUID NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoUntil" TIMESTAMP(3) NOT NULL,
    "recoveryUntil" TIMESTAMP(3) NOT NULL,
    "revertedById" UUID,
    "revertedAt" TIMESTAMP(3),

    CONSTRAINT "ContactCallChangeSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContactCall_storageKey_key" ON "ContactCall"("storageKey");

-- CreateIndex
CREATE INDEX "ContactCall_discoveryId_calledAt_idx" ON "ContactCall"("discoveryId", "calledAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContactCallTranscript_callId_version_key" ON "ContactCallTranscript"("callId", "version");

-- CreateIndex
CREATE INDEX "ContactCallExtraction_transcriptId_createdAt_idx" ON "ContactCallExtraction"("transcriptId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContactCallChangeSet_extractionId_key" ON "ContactCallChangeSet"("extractionId");

-- CreateIndex
CREATE INDEX "ContactCallChangeSet_appliedAt_idx" ON "ContactCallChangeSet"("appliedAt");

-- AddForeignKey
ALTER TABLE "ContactCall" ADD CONSTRAINT "ContactCall_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCall" ADD CONSTRAINT "ContactCall_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallTranscript" ADD CONSTRAINT "ContactCallTranscript_callId_fkey" FOREIGN KEY ("callId") REFERENCES "ContactCall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallTranscript" ADD CONSTRAINT "ContactCallTranscript_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallExtraction" ADD CONSTRAINT "ContactCallExtraction_transcriptId_fkey" FOREIGN KEY ("transcriptId") REFERENCES "ContactCallTranscript"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallExtraction" ADD CONSTRAINT "ContactCallExtraction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallChangeSet" ADD CONSTRAINT "ContactCallChangeSet_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "ContactCallExtraction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallChangeSet" ADD CONSTRAINT "ContactCallChangeSet_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCallChangeSet" ADD CONSTRAINT "ContactCallChangeSet_revertedById_fkey" FOREIGN KEY ("revertedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


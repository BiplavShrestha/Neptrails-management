-- Additive only: no changes to existing Discovery, audio, transcript or review data.
CREATE TABLE "ContactCallExtractionRequest" (
    "id" UUID NOT NULL,
    "transcriptId" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "retryAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "extractionId" UUID,
    CONSTRAINT "ContactCallExtractionRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContactCallExtractionRequest_extractionId_key" ON "ContactCallExtractionRequest"("extractionId");
CREATE INDEX "ContactCallExtractionRequest_transcriptId_createdAt_idx" ON "ContactCallExtractionRequest"("transcriptId", "createdAt");
CREATE INDEX "ContactCallExtractionRequest_createdAt_idx" ON "ContactCallExtractionRequest"("createdAt");
ALTER TABLE "ContactCallExtractionRequest" ADD CONSTRAINT "ContactCallExtractionRequest_transcriptId_fkey" FOREIGN KEY ("transcriptId") REFERENCES "ContactCallTranscript"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContactCallExtractionRequest" ADD CONSTRAINT "ContactCallExtractionRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContactCallExtractionRequest" ADD CONSTRAINT "ContactCallExtractionRequest_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "ContactCallExtraction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

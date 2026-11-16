-- Additive only: preserve all Discovery, recording and transcript source data.
CREATE TABLE "ContactCallTranscription" (
    "id" UUID NOT NULL,
    "callId" UUID NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "requestedLanguage" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "text" TEXT,
    "language" TEXT,
    "errorCode" TEXT,
    "retryAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "acceptedTranscriptId" UUID,
    CONSTRAINT "ContactCallTranscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContactCallTranscription_acceptedTranscriptId_key" ON "ContactCallTranscription"("acceptedTranscriptId");
CREATE INDEX "ContactCallTranscription_callId_createdAt_idx" ON "ContactCallTranscription"("callId", "createdAt");
ALTER TABLE "ContactCallTranscription" ADD CONSTRAINT "ContactCallTranscription_callId_fkey" FOREIGN KEY ("callId") REFERENCES "ContactCall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContactCallTranscription" ADD CONSTRAINT "ContactCallTranscription_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContactCallTranscription" ADD CONSTRAINT "ContactCallTranscription_acceptedTranscriptId_fkey" FOREIGN KEY ("acceptedTranscriptId") REFERENCES "ContactCallTranscript"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

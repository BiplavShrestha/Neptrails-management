-- Shared workflow question metadata only. Existing business rows and GIS indexes are untouched.
CREATE TABLE "DiscoveryStageGuide" (
    "status" "DiscoveryStatus" NOT NULL,
    "questions" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DiscoveryStageGuide_pkey" PRIMARY KEY ("status")
);

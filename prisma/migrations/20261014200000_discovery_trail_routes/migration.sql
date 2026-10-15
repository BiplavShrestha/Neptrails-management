-- Additive only: existing properties remain unassigned; preserve all source fields.
ALTER TABLE "Discovery" ADD COLUMN "trailRoutes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

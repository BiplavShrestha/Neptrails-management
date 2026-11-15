-- External Discovery ID supplied by the reviewed cleaned CSV. This is separate
-- from the application's internal Discovery.id and is intentionally non-unique.
ALTER TABLE "Discovery" ADD COLUMN "source_discovery_id" UUID;

CREATE INDEX "Discovery_source_discovery_id_idx"
ON "Discovery"("source_discovery_id");

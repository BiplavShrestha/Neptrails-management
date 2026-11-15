BEGIN;
-- Add a shared catalogue without changing any Discovery/source columns.
CREATE TABLE "DiscoveryTrailRoute" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiscoveryTrailRoute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiscoveryTrailRoute_nameKey_key" ON "DiscoveryTrailRoute"("nameKey");
CREATE UNIQUE INDEX "DiscoveryTrailRoute_slug_key" ON "DiscoveryTrailRoute"("slug");
CREATE INDEX "DiscoveryTrailRoute_name_idx" ON "DiscoveryTrailRoute"("name");
CREATE INDEX "DiscoveryTrailRoute_isActive_idx" ON "DiscoveryTrailRoute"("isActive");
CREATE TABLE "DiscoveryTrailRouteAssignment" (
  "discoveryId" UUID NOT NULL,
  "trailRouteId" UUID NOT NULL,
  CONSTRAINT "DiscoveryTrailRouteAssignment_pkey" PRIMARY KEY ("discoveryId", "trailRouteId"),
  CONSTRAINT "DiscoveryTrailRouteAssignment_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "Discovery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DiscoveryTrailRouteAssignment_trailRouteId_fkey" FOREIGN KEY ("trailRouteId") REFERENCES "DiscoveryTrailRoute"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "DiscoveryTrailRouteAssignment_trailRouteId_idx" ON "DiscoveryTrailRouteAssignment"("trailRouteId");
-- Preserve actual labels, including links for deleted Discoveries, with no inferred routes.
-- Generated slugs avoid collisions/transliteration loss; they can be edited in the UI.
WITH labels AS (
  SELECT normalize(regexp_replace(btrim(label), '[[:space:]]+', ' ', 'g'), NFC) AS name
  FROM "Discovery" d CROSS JOIN LATERAL unnest(d."trailRoutes") AS label
), canonical AS (
  SELECT lower(name) AS key, min(name) AS name FROM labels WHERE name <> '' GROUP BY lower(name)
)
INSERT INTO "DiscoveryTrailRoute" (id, name, "nameKey", slug, "updatedAt")
SELECT md5('discovery-trail-route:' || key)::uuid, name, key, 'imported-' || md5(key), CURRENT_TIMESTAMP FROM canonical;
INSERT INTO "DiscoveryTrailRouteAssignment" ("discoveryId", "trailRouteId")
SELECT DISTINCT d.id, r.id FROM "Discovery" d
CROSS JOIN LATERAL unnest(d."trailRoutes") AS label
JOIN "DiscoveryTrailRoute" r ON r."nameKey" = lower(normalize(regexp_replace(btrim(label), '[[:space:]]+', ' ', 'g'), NFC));

COMMIT;

-- Legacy backfill used UUID-shaped hashes, which may not contain RFC UUID bits.
-- Prisma/API UUID validation requires standard variant and version bits.
-- Keep already-valid IDs; ON UPDATE CASCADE preserves every property connection.
-- Never touch Discovery/source columns or infer new routes.
BEGIN;
UPDATE "DiscoveryTrailRoute"
SET id = gen_random_uuid()
WHERE id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
COMMIT;

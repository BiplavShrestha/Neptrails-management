-- Canonical FIDs are separate from source IDs. Preserve usable existing numbers,
-- then allocate above their maximum for missing/duplicate/non-numeric source IDs.
-- Includes deleted rows, so recovery cannot reuse an identifier.
BEGIN;
LOCK TABLE "Discovery" IN ACCESS EXCLUSIVE MODE;
ALTER TABLE "Discovery" ADD COLUMN "fid" INTEGER,
  ADD COLUMN "onboardingLikelihood" INTEGER;
CREATE SEQUENCE "Discovery_fid_seq" AS INTEGER;
ALTER SEQUENCE "Discovery_fid_seq" OWNED BY "Discovery"."fid";

WITH candidates AS (
  SELECT "id", "createdAt",
    CASE WHEN btrim("finalpoint_fid") ~ '^[0-9]{1,10}$'
      THEN CASE WHEN btrim("finalpoint_fid")::bigint BETWEEN 1 AND 2147483646
        THEN btrim("finalpoint_fid")::integer END
    END AS candidate
  FROM "Discovery"
), ranked AS (
  SELECT "id", candidate,
    row_number() OVER (PARTITION BY candidate ORDER BY "createdAt", "id") AS occurrence
  FROM candidates WHERE candidate IS NOT NULL
)
UPDATE "Discovery" AS d SET "fid" = ranked.candidate
FROM ranked WHERE d."id" = ranked."id" AND ranked.occurrence = 1;

WITH remaining AS (
  SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS offset
  FROM "Discovery" WHERE "fid" IS NULL
), baseline AS (SELECT COALESCE(max("fid"), 0) AS maximum FROM "Discovery")
UPDATE "Discovery" AS d SET "fid" = (baseline.maximum + remaining.offset)::integer
FROM remaining, baseline WHERE d."id" = remaining."id";

SELECT setval('"Discovery_fid_seq"', COALESCE(max("fid"), 0)::bigint + 1, false) FROM "Discovery";
ALTER TABLE "Discovery" ALTER COLUMN "fid" SET DEFAULT nextval('"Discovery_fid_seq"'),
  ALTER COLUMN "fid" SET NOT NULL,
  ADD CONSTRAINT "Discovery_fid_positive" CHECK ("fid" > 0),
  ADD CONSTRAINT "Discovery_onboardingLikelihood_range" CHECK ("onboardingLikelihood" BETWEEN 1 AND 5);
CREATE UNIQUE INDEX "Discovery_fid_key" ON "Discovery"("fid");
COMMIT;

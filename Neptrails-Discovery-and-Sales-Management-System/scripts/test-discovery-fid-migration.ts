import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";

// Opt-in integration check: an isolated random schema, removed in finally.
// Never inserts fixtures into public.Discovery or changes real accounts.
const schema = `fid_test_${randomUUID().replaceAll("-", "")}`;
const migration = readFileSync("prisma/migrations/20261012090000_discovery_fid_likelihood/migration.sql", "utf8");

function sql(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile("docker", ["compose", "exec", "-T", "database", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q'], (error) => {
      if (error) reject(new Error("Isolated FID migration check failed.")); else resolve();
    });
    child.stdin!.end(`DO $$ BEGIN IF current_database() <> 'neptrails_discovery' THEN RAISE EXCEPTION 'Wrong database'; END IF; END $$;\n${text}`);
  });
}

async function main() {
  try {
    await sql(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";
      CREATE TABLE "Discovery" ("id" text PRIMARY KEY, "finalpoint_fid" text, "createdAt" timestamptz DEFAULT now(), "deletedAt" timestamptz);
      INSERT INTO "Discovery" ("id", "finalpoint_fid") VALUES ('a','101'),('b','101'),('c','00101'),('d',NULL),('e','text'),('f','4564'),('g','9999999999999999999999');
      INSERT INTO "Discovery" ("id", "finalpoint_fid", "deletedAt") VALUES ('h','999',now());
      ${migration}
      DO $$ BEGIN
        IF (SELECT count(DISTINCT fid) FROM "Discovery") <> 8 THEN RAISE EXCEPTION 'Duplicate backfill'; END IF;
        IF (SELECT fid FROM "Discovery" WHERE id='a') <> 101 THEN RAISE EXCEPTION 'Legacy FID changed'; END IF;
        IF (SELECT fid FROM "Discovery" WHERE id='h') <> 999 THEN RAISE EXCEPTION 'Deleted FID lost'; END IF;
        IF (SELECT "finalpoint_fid" FROM "Discovery" WHERE id='c') <> '00101' THEN RAISE EXCEPTION 'Source changed'; END IF;
        IF EXISTS (SELECT 1 FROM "Discovery" WHERE "onboardingLikelihood" IS NOT NULL) THEN RAISE EXCEPTION 'Invented rating'; END IF;
        BEGIN INSERT INTO "Discovery" (id,fid) VALUES ('duplicate',101); RAISE EXCEPTION 'Duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
        BEGIN UPDATE "Discovery" SET "onboardingLikelihood"=6; RAISE EXCEPTION 'Bad rating accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
      END $$;`);
    await Promise.all(["one", "two"].map((batch) => sql(`SET search_path TO "${schema}";
      INSERT INTO "Discovery" (id,"finalpoint_fid") SELECT '${batch}_' || n, '101' FROM generate_series(1,50) n;`)));
    await sql(`SET search_path TO "${schema}"; DO $$ BEGIN
      IF (SELECT count(DISTINCT fid) FROM "Discovery") <> 108 THEN RAISE EXCEPTION 'Concurrent FID collision'; END IF;
      IF EXISTS (SELECT 1 FROM "Discovery" WHERE id LIKE 'one_%' AND fid <= 4564) THEN RAISE EXCEPTION 'Sequence not advanced'; END IF;
    END $$;`);
    console.log("Isolated migration passed: source preservation, deleted FIDs, backfill, rating constraint, unique constraint, and 100 concurrent inserts.");
  } finally {
    await sql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`);
  }
}
main().catch(() => { console.error("Isolated migration check failed; inspect the migration before applying it."); process.exitCode = 1; });

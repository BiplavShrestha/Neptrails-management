import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Prisma, PrismaClient } from "@prisma/client";

import { acquireDiscoveryLifecycleLock } from "../src/server/deletion/lifecycle-lock";
import {
  parseSourceDiscoveryIds,
  planSourceDiscoveryIdImport,
  type SourceDiscoveryIdRow,
} from "./source-discovery-ids";

const SOURCE = "/Users/biplavshrestha_office/Documents/cleaned.csv";
const SOURCE_SHA256 = "57fd71ab0f909b8d78834c91329c494b7ba56c7c3287b5384efbfa84a3270e57";
const EXPECTED_ROWS = 242;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const encode = (value: unknown) => JSON.stringify(value);
type Db = PrismaClient | Prisma.TransactionClient;

async function makePlan(db: Db, rows: SourceDiscoveryIdRow[]) {
  const records = await db.discovery.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      fid: true,
      finalpointFid: true,
      sourceDiscoveryId: true,
      deletedAt: true,
    },
  });
  const planned = planSourceDiscoveryIdImport(rows, records);
  const snapshot = records.map((record) => ({
    id: record.id,
    fid: record.fid,
    finalpointFid: record.finalpointFid,
    sourceDiscoveryId: record.sourceDiscoveryId,
    deletedAt: record.deletedAt?.toISOString() ?? null,
  }));
  const digest = hash(encode({ rows, snapshot }));
  return { ...planned, snapshot, digest };
}

async function main() {
  if (process.loadEnvFile) process.loadEnvFile(".env");
  const args = process.argv.slice(2);
  const apply = args[0] === "--apply";
  const expectedPlan = apply ? args[2] : null;
  if (
    !(args.length === 1 && args[0] === "--dry-run") &&
    !(
      args.length === 3 &&
      apply &&
      args[1] === "--expected-plan" &&
      /^[a-f0-9]{64}$/.test(expectedPlan ?? "")
    )
  ) {
    throw new Error("Use --dry-run or --apply --expected-plan SHA256.");
  }

  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  if (
    !["localhost", "127.0.0.1"].includes(databaseUrl.hostname) ||
    databaseUrl.port !== "55432" ||
    databaseUrl.pathname !== "/neptrails_discovery" ||
    (databaseUrl.searchParams.get("schema") ?? "public") !== "public"
  ) {
    throw new Error("Refusing an unexpected database target.");
  }

  const bytes = readFileSync(SOURCE);
  if (hash(bytes) !== SOURCE_SHA256) {
    throw new Error("CSV checksum changed; review the source again.");
  }
  const rows = parseSourceDiscoveryIds(bytes.toString("utf8"));
  if (rows.length !== EXPECTED_ROWS) {
    throw new Error("CSV row count differs from the reviewed source.");
  }

  const db = new PrismaClient();
  try {
    const database = await db.$queryRaw<Array<{ name: string }>>`
      SELECT current_database() AS name
    `;
    if (database[0]?.name !== "neptrails_discovery") {
      throw new Error("Refusing an unexpected database target.");
    }

    const plan = await makePlan(db, rows);
    const example = plan.updates.find(({ finalpointFid }) => finalpointFid === "3271") ??
      rows.find(({ finalpointFid }) => finalpointFid === "3271");
    const report = {
      csvRows: rows.length,
      matched: plan.matched,
      uniqueSourceDiscoveryIds: plan.uniqueSourceDiscoveryIds,
      repeatedSourceDiscoveryIds: plan.repeatedSourceDiscoveryIds,
      protectedFids: plan.protectedFids,
      alreadyCurrent: plan.unchangedFids.length,
      recordsToUpdate: plan.updates.length,
      example3271: example?.sourceDiscoveryId ?? null,
      sourceSha256: SOURCE_SHA256,
      planDigest: plan.digest,
    };
    console.log(encode(report));
    if (!apply) {
      console.log("Dry run only. No records changed.");
      return;
    }
    if (plan.digest !== expectedPlan) {
      throw new Error("Preview changed; run --dry-run again before applying.");
    }
    if (!plan.updates.length) {
      console.log("Already up to date. No records changed.");
      return;
    }

    const backupRoot = path.resolve(
      "storage/imports",
      `source-discovery-ids-20261028-${randomUUID()}`,
    );
    mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
    const archivedSource = path.join(backupRoot, "source.csv");
    copyFileSync(SOURCE, archivedSource);
    chmodSync(archivedSource, 0o600);
    writeFileSync(
      path.join(backupRoot, "before-and-plan.json"),
      encode({ report, snapshot: plan.snapshot, updates: plan.updates }),
      { flag: "wx", mode: 0o600 },
    );

    await db.$transaction(async (tx) => {
      for (const id of plan.updates.map(({ id }) => id).sort()) {
        await acquireDiscoveryLifecycleLock(tx, id);
      }
      const fresh = await makePlan(tx, rows);
      if (fresh.digest !== plan.digest) {
        throw new Error("Preview changed during backup; transaction cancelled.");
      }
      for (const update of fresh.updates) {
        const changed = await tx.discovery.update({
          where: { id: update.id },
          data: { sourceDiscoveryId: update.sourceDiscoveryId },
          select: { id: true, sourceDiscoveryId: true },
        });
        assert.equal(changed.sourceDiscoveryId, update.sourceDiscoveryId);
        await tx.auditLog.create({
          data: {
            action: "DISCOVERY_SOURCE_ID_IMPORTED",
            entityType: "Discovery",
            entityId: update.id,
            entityLabel: `FID ${update.fid}`,
            oldValue: { sourceDiscoveryId: null },
            newValue: { sourceDiscoveryId: update.sourceDiscoveryId },
            metadata: {
              source: "cleaned.csv",
              sourceSha256: SOURCE_SHA256,
              sourceRow: update.sourceRow,
              sourceFid: update.finalpointFid,
            },
          },
          select: { id: true },
        });
      }
      const recheck = await makePlan(tx, rows);
      assert.equal(recheck.updates.length, 0, "Discovery ID import is not idempotent.");
      assert.deepEqual(
        recheck.protectedFids,
        fresh.protectedFids,
        "Protected Discovery coverage changed.",
      );
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 60_000,
    });

    const verified = await makePlan(db, rows);
    assert.equal(verified.updates.length, 0, "Post-commit verification failed.");
    const result = {
      ...report,
      committed: true,
      verifiedIdempotent: true,
      protectedRecordsUnchanged: true,
      backupRoot,
    };
    writeFileSync(path.join(backupRoot, "result.json"), encode(result), {
      flag: "wx",
      mode: 0o600,
    });
    console.log(encode(result));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error("Discovery ID import did not complete. No automatic retry.");
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    console.error(`Prisma code: ${error.code}`);
  } else if (
    error instanceof Error &&
    /^(Use |CSV |Source FID |Discovery ID |Preview |Refusing )/.test(error.message)
  ) {
    console.error(error.message);
  }
  process.exitCode = 1;
});

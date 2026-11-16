import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { IMAGE_COLLECTIONS } from "../src/lib/discovery-fields";
import { acquireDiscoveryLifecycleLock } from "../src/server/deletion/lifecycle-lock";
import { readDiscoveryLocations, writeDiscoveryLocation } from "../src/server/discoveries/discovery-gis";
import { buildCleanedSalesPatch, isProtectedSalesRecord, parseCleanedSales, PROTECTED_FIDS } from "./cleaned-sales-data";

// Deliberately restricted to this reviewed source and standalone local database.
const SOURCE_SHA256 = "86911fbd92f8a48d2f19df33f960584bc5d84a1f4bd8929761640de6849e4343";
const SOURCE = "/Users/biplavshrestha_office/Documents/cleaned imp.csv";
const PHOTO_ROOT = "/Users/biplavshrestha_office/Documents/Sales";
const invariantTables = ["ContactLog", "DiscoveryTask", "DiscoveryStatusHistory", "DiscoveryVerification", "DiscoveryClaim", "DiscoveryNote", "ContactCall", "ContactCallTranscript", "ContactCallTranscription", "ContactCallExtraction", "ContactCallExtractionRequest", "ContactCallChangeSet", "DiscoveryTrailRouteAssignment", "DiscoveryArea", "DiscoveryType", "DiscoveryTrailRoute", "DiscoveryStageGuide", "DeletionRecord", "DeletionGroup"] as const;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const encode = (value: unknown) => JSON.stringify(value);
type Db = PrismaClient | Prisma.TransactionClient;

async function capture(db: Db) {
  const raw = await db.$queryRaw<Array<{ record: Record<string, Prisma.JsonValue> }>>`SELECT to_jsonb(d) AS record FROM "Discovery" d ORDER BY id`;
  const invariants: Record<string, string> = {};
  for (const table of invariantTables) {
    // SQL identifiers are fixed source constants, never input from the CSV.
    const result = await db.$queryRaw<Array<{ digest: string }>>(Prisma.sql`SELECT md5(COALESCE(string_agg(to_jsonb(t)::text, ',' ORDER BY to_jsonb(t)::text), '')) AS digest FROM ${Prisma.raw(`"${table}"`)} t`);
    invariants[table] = result[0]!.digest;
  }
  const sources = await db.discoverySource.findMany({ orderBy: { id: "asc" } });
  return { records: raw.map(({ record }) => record), invariants, sources };
}

async function makePlan(db: Db, rows: ReturnType<typeof parseCleanedSales>) {
  const records = await db.discovery.findMany({ orderBy: { id: "asc" } });
  for (const fid of PROTECTED_FIDS) if (records.filter(record => record.fid === fid).length !== 1) throw new Error("Protected FID is missing or ambiguous.");
  const locations = await readDiscoveryLocations(db, records.map(record => record.id));
  const types = await db.discoveryType.findMany({ where: { isActive: true }, select: { id: true, name: true } });
  const typeIds = new Map(types.map(type => [type.name, type.id]));
  const matched = rows.map(row => {
    const matches = records.filter(record => record.finalpointFid === row.finalpointFid);
    if (matches.length !== 1) throw new Error(`Source FID ${row.finalpointFid} is missing or ambiguous; no automatic creation or fuzzy matching.`);
    return { row, current: matches[0]! };
  });
  const eligible = matched.filter(({ current }) => !isProtectedSalesRecord(current));
  const changes = eligible.map(({ row, current }) => ({ id: current.id, fid: current.fid, sourceFid: row.finalpointFid, sourceRow: row.sourceRow,
    patch: buildCleanedSalesPatch(row, current, locations.get(current.id) ?? null, typeIds) })).filter(change => Object.keys(change.patch).length);
  const snapshot = await capture(db);
  const sourceAdditions = eligible.filter(({ row, current }) => !snapshot.sources.some(source => source.discoveryId === current.id && source.sourceType === "CLEANED_CSV" && source.externalReference === `${SOURCE_SHA256}:${row.finalpointFid}`)).map(({ current }) => current.id);
  const fieldChanges: Record<string, number> = {};
  for (const change of changes) for (const field of Object.keys(change.patch)) fieldChanges[field] = (fieldChanges[field] ?? 0) + 1;
  const summary = { csvRows: rows.length, matched: matched.length, eligible: eligible.length, changedRecords: changes.length, sourceRecordsToAdd: sourceAdditions.length,
    protectedFids: [...PROTECTED_FIDS], protectedCsvRows: matched.filter(({ current }) => isProtectedSalesRecord(current)).map(({ current }) => current.fid),
    fieldChanges, invalidCoordinates: eligible.filter(({ row }) => row.invalidCoordinate).map(({ current }) => current.fid),
    withheldDetails: eligible.filter(({ row }) => row.detailsWithheld).map(({ current }) => current.fid),
    unmappedTypesPreserved: eligible.filter(({ row }) => row.rawType && !row.typeName).map(({ current }) => current.fid) };
  return { changes, sourceAdditions, eligible, snapshot, summary, digest: hash(encode({ changes, snapshot, types })) };
}

async function inspectPhotos(rows: ReturnType<typeof parseCleanedSales>, imageRoot: string) {
  const sourceRoot = realpathSync(path.join(PHOTO_ROOT, "Photos"));
  const refs = [...new Set(rows.flatMap(row => IMAGE_COLLECTIONS.flatMap(key => row[key])))].sort();
  return Promise.all(refs.map(async ref => {
    const from = realpathSync(path.resolve(PHOTO_ROOT, ref));
    if (!from.startsWith(sourceRoot + path.sep) || !statSync(from).isFile() || statSync(from).size > 64 * 1024 * 1024) throw new Error("Image path or size validation failed.");
    const bytes = readFileSync(from);
    const checksum = hash(bytes);
    const metadata = await sharp(bytes, { limitInputPixels: 268_402_689, animated: false }).metadata();
    if (!["jpeg", "png"].includes(metadata.format ?? "")) throw new Error("Image format validation failed.");
    const to = path.join(imageRoot, ref);
    if (existsSync(to) && (!realpathSync(to).startsWith(imageRoot + path.sep) || hash(readFileSync(to)) !== checksum)) throw new Error("Image copy conflicts with existing storage; no originals were overwritten.");
    return { ref, from, to, checksum, missing: !existsSync(to) };
  }));
}

async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const args = process.argv.slice(2);
  const apply = args[0] === "--apply";
  if (!(args.length === 1 && args[0] === "--dry-run") && !(args.length === 3 && apply && args[1] === "--expected-plan" && /^[a-f0-9]{64}$/.test(args[2]!))) throw new Error("Use --dry-run or --apply --expected-plan SHA256.");
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "55432" || url.pathname !== "/neptrails_discovery" || (url.searchParams.get("schema") ?? "public") !== "public") throw new Error("Refusing an unexpected database target.");
  const bytes = readFileSync(SOURCE);
  if (hash(bytes) !== SOURCE_SHA256) throw new Error("CSV checksum changed; review the source again.");
  const rows = parseCleanedSales(bytes.toString("utf8"));
  if (rows.length !== 242) throw new Error("CSV row count differs from the reviewed source.");
  const imageRoot = realpathSync(process.env.DISCOVERY_IMAGE_ROOT || "storage/sales");
  if (imageRoot !== realpathSync("storage/sales")) throw new Error("Refusing an unexpected image storage target.");
  const db = new PrismaClient();
  try {
    const database = await db.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (database[0]?.name !== "neptrails_discovery") throw new Error("Refusing an unexpected database target.");
    const plan = await makePlan(db, rows);
    const photos = await inspectPhotos(plan.eligible.map(({ row }) => row), imageRoot);
    const report = { ...plan.summary, sourceSha256: SOURCE_SHA256, planDigest: plan.digest, uniqueImages: photos.length, imagesToCopy: photos.filter(photo => photo.missing).length };
    console.log(encode(report));
    if (!apply) { console.log("Dry run only. No records or files changed."); return; }
    if (plan.digest !== args[2]) throw new Error("Preview changed; run --dry-run again before applying.");
    if (!plan.changes.length && !plan.sourceAdditions.length) { console.log("Already up to date. No records or files changed."); return; }

    const backupRoot = path.resolve("storage/imports", `cleaned-sales-20261027-${randomUUID()}`);
    mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
    // Dedicated local database only. Never log the dump or subprocess errors.
    const dump = execFileSync("docker", ["compose", "exec", "-T", "database", "sh", "-c", 'test "$POSTGRES_DB" = neptrails_discovery && exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-acl'], { maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    if (dump.subarray(0, 5).toString() !== "PGDMP") throw new Error("Database backup validation failed.");
    writeFileSync(path.join(backupRoot, "before.dump"), dump, { flag: "wx", mode: 0o600 });
    execFileSync("docker", ["compose", "exec", "-T", "database", "pg_restore", "--list"], { input: dump, maxBuffer: 10 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
    writeFileSync(path.join(backupRoot, "source.csv"), bytes, { flag: "wx", mode: 0o600 });
    writeFileSync(path.join(backupRoot, "before-and-plan.json"), encode({ report, snapshot: plan.snapshot, changes: plan.changes, photos: photos.map(({ ref, checksum }) => ({ ref, checksum })) }), { flag: "wx", mode: 0o600 });
    for (const photo of photos.filter(photo => photo.missing)) {
      mkdirSync(path.dirname(photo.to), { recursive: true, mode: 0o700 });
      copyFileSync(photo.from, photo.to, constants.COPYFILE_EXCL); chmodSync(photo.to, 0o600);
      if (hash(readFileSync(photo.to)) !== photo.checksum) throw new Error("Image copy checksum failed.");
    }
    await db.$transaction(async tx => {
      for (const id of plan.snapshot.records.map(record => String(record.id)).sort()) await acquireDiscoveryLifecycleLock(tx, id);
      const fresh = await makePlan(tx, rows);
      if (fresh.digest !== plan.digest) throw new Error("Preview changed during backup; transaction cancelled.");
      for (const { row, current } of fresh.eligible) {
        const change = fresh.changes.find(item => item.id === current.id);
        const addSource = fresh.sourceAdditions.includes(current.id);
        if (!change && !addSource) continue;
        if (isProtectedSalesRecord(current)) throw new Error("Protected FID reached update guard.");
        if (change) {
          const { location, ...fields } = change.patch;
          await tx.discovery.update({ where: { id: current.id }, data: fields });
          if (location) await writeDiscoveryLocation(tx, current.id, location);
        }
        const externalReference = `${SOURCE_SHA256}:${row.finalpointFid}`;
        if (addSource) {
          await tx.discoverySource.create({ data: { discoveryId: current.id, sourceType: "CLEANED_CSV", externalReference,
            notes: `cleaned imp.csv, row ${row.sourceRow}. Original Type: ${row.rawType || "not supplied"}. Survey date/time as supplied: ${row.date} ${row.time}. Source device: ${row.source || "not supplied"}.` } });
        }
        await tx.auditLog.create({ data: { action: "DISCOVERY_SALES_REFRESHED", entityType: "Discovery", entityId: current.id,
          metadata: { sourceSha256: SOURCE_SHA256, sourceRow: row.sourceRow, sourceFid: row.finalpointFid, fields: Object.keys(change?.patch ?? {}), provenanceAdded: addSource, backupDirectory: path.basename(backupRoot) } } });
      }
      const after = await capture(tx);
      assert.deepEqual(after.invariants, fresh.snapshot.invariants, "Workflow/contact/recording data changed.");
      assert.equal(after.records.length, fresh.snapshot.records.length, "Discovery count changed.");
      for (const before of fresh.snapshot.records) {
        const current = after.records.find(record => record.id === before.id)!;
        const change = fresh.changes.find(item => item.id === before.id);
        const permitted = new Set(change ? ["updatedAt", ...Object.keys(change.patch).map(key => key === "location" ? "locationCoordinate" : key)] : []);
        for (const key of Object.keys(before)) if (!permitted.has(key)) assert.deepEqual(current[key], before[key], `Unplanned field changed: ${key}.`);
        if (change) for (const [key, value] of Object.entries(change.patch)) if (key !== "location") assert.deepEqual(current[key], value, `Import verification failed for ${key}.`);
      }
      for (const before of fresh.snapshot.sources) assert.deepEqual(after.sources.find(source => source.id === before.id), before, "Existing source changed.");
      assert.equal(after.sources.length - fresh.snapshot.sources.length, fresh.sourceAdditions.length, "Unexpected provenance count.");
      const recheck = await makePlan(tx, rows);
      assert.equal(recheck.changes.length + recheck.sourceAdditions.length, 0, "Import is not idempotent.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 120_000 });
    const verified = await makePlan(db, rows);
    assert.equal(verified.changes.length + verified.sourceAdditions.length, 0, "Post-commit verification failed.");
    const result = { ...report, committed: true, verifiedIdempotent: true, protectedRecordsUnchanged: true, relatedHistoryUnchanged: true, backupRoot };
    writeFileSync(path.join(backupRoot, "result.json"), encode(result), { flag: "wx", mode: 0o600 });
    console.log(encode(result));
  } finally { await db.$disconnect(); }
}

main().catch(error => {
  // Assertion details and provider/database exceptions can contain private data.
  console.error("Sales refresh did not complete. No automatic retry; inspect the private backup and rerun a dry run.");
  if (error instanceof Prisma.PrismaClientKnownRequestError) console.error(`Prisma code: ${error.code}`);
  else if (error instanceof Error && /^(Use |CSV |Protected |Source FID |Preview |Refusing |Image |Database backup |Private-data |Missing or duplicate |Invalid image |Unsafe or duplicate |Conflicting image |Unmatched or deleted |Mapped type |Unsupported existing)/.test(error.message)) console.error(error.message);
  process.exitCode = 1;
});

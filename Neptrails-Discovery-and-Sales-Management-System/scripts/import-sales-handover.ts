import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { DiscoveryStatus, Prisma, PrismaClient } from "@prisma/client";

import { createDiscoveryRequestSchema } from "../src/app/api/discoveries/request";
import { writeDiscoveryLocation } from "../src/server/discoveries/discovery-gis";
import { parseSalesHandover, summarizeSalesHandover, type SalesHandoverRecord } from "./sales-handover-data";

// This one-time importer is locked to the Sales handover reviewed on 2026-10-06.
// A changed source requires a fresh review of mappings and sensitive content.
const EXPECTED_SOURCE_SHA256 = "a7f32ad6b94d96679c8b0f385a43f943fb6c21aa6f9a4f6250b7bb7b74924384";
const DATABASE_NAME = "neptrails_discovery";
const DATABASE_PORT = "55432";
const SOURCE_DOCUMENT = "Sales/Discovery_finalpoint_list.md";

type PreparedRecord = SalesHandoverRecord & { id: string; typeId: string | null };

async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const args = process.argv.slice(2);
  const sourceIndex = args.indexOf("--source");
  if (sourceIndex < 0 || !args[sourceIndex + 1] || args.some((arg) => !["--source", "--apply", "--dry-run", args[sourceIndex + 1]].includes(arg))) {
    throw new Error("Use --source PATH with either --dry-run or --apply.");
  }
  const apply = args.includes("--apply");
  if (apply === args.includes("--dry-run")) throw new Error("Choose exactly one of --dry-run or --apply.");
  const sourcePath = realpathSync(args[sourceIndex + 1]!);
  const sourceBytes = readFileSync(sourcePath);
  const sourceSha256 = createHash("sha256").update(sourceBytes).digest("hex");
  if (sourceSha256 !== EXPECTED_SOURCE_SHA256) throw new Error("Sales handover checksum changed; review the source before importing.");
  const sourceDir = path.dirname(sourcePath);
  const photosDir = path.join(sourceDir, "Photos") + path.sep;
  const records = parseSalesHandover(sourceBytes.toString("utf8"), (relativePath) => {
    const absolutePath = path.resolve(sourceDir, relativePath);
    return absolutePath.startsWith(photosDir) && existsSync(absolutePath) && statSync(absolutePath).isFile();
  });
  const summary = summarizeSalesHandover(records);
  if (summary.records !== 261 || summary.finalpoint !== 242 || summary.iphoneNotes !== 19) {
    throw new Error("Sales handover record counts differ from the reviewed source.");
  }
  assertDedicatedDatabaseUrl();
  const client = new PrismaClient();
  try {
    const [databaseRow, types, existingFids, existingSources] = await Promise.all([
      client.$queryRaw<Array<{ databaseName: string }>>`SELECT current_database() AS "databaseName"`,
      client.discoveryType.findMany({ select: { id: true, name: true, isActive: true } }),
      client.discovery.findMany({ where: { finalpointFid: { in: records.flatMap(({ finalpointFid }) => finalpointFid ? [finalpointFid] : []) } }, select: { id: true }, take: 1 }),
      client.discoverySource.findMany({ where: { sourceType: { in: ["FINALPOINT", "IPHONE_NOTES"] }, externalReference: { in: records.map(({ externalReference }) => externalReference) } }, select: { id: true }, take: 1 }),
    ]);
    if (databaseRow[0]?.databaseName !== DATABASE_NAME) throw new Error("Refusing an unexpected database target.");
    if (existingFids.length || existingSources.length) throw new Error("Matching Sales data already exists; no records were imported.");

    const typeIds = new Map(types.filter(({ isActive }) => isActive).map(({ id, name }) => [name, id]));
    const prepared: PreparedRecord[] = records.map((record) => {
      const typeId = record.typeName ? typeIds.get(record.typeName) : null;
      if (record.typeName && !typeId) throw new Error(`A mapped Discovery Type is unavailable at source row ${record.sourceRow}.`);
      const parsed = createDiscoveryRequestSchema.safeParse({
        finalpointFid: record.finalpointFid,
        name: record.name,
        propertyName: record.propertyName,
        typeId,
        phone: record.phone,
        address: record.address,
        details: record.details,
        areaId: null,
        location: record.location,
        photos: record.photos.length ? record.photos : null,
        discoveryListingImages: record.discoveryListingImages.length ? record.discoveryListingImages : null,
        informationImages: record.informationImages.length ? record.informationImages : null,
      });
      if (!parsed.success) throw new Error(`Discovery validation failed at source row ${record.sourceRow}.`);
      return { ...record, id: randomUUID(), typeId: typeId ?? null };
    });

    console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", database: DATABASE_NAME, sourceSha256, ...summary }, null, 2));
    if (!apply) {
      console.log("No database records were changed.");
      return;
    }

    await client.$transaction(async (transaction) => {
      // Recheck inside the transaction so a concurrent import cannot create a duplicate batch.
      const [fidCollision, sourceCollision] = await Promise.all([
        transaction.discovery.findFirst({ where: { finalpointFid: { in: prepared.flatMap(({ finalpointFid }) => finalpointFid ? [finalpointFid] : []) } }, select: { id: true } }),
        transaction.discoverySource.findFirst({ where: { sourceType: { in: ["FINALPOINT", "IPHONE_NOTES"] }, externalReference: { in: prepared.map(({ externalReference }) => externalReference) } }, select: { id: true } }),
      ]);
      if (fidCollision || sourceCollision) throw new Error("Matching Sales data appeared during import; the transaction was rolled back.");

      await transaction.discovery.createMany({ data: prepared.map((record) => ({
        id: record.id,
        finalpointFid: record.finalpointFid,
        name: record.name,
        propertyName: record.propertyName,
        typeId: record.typeId,
        phone: record.phone,
        address: record.address,
        details: record.details,
        areaId: null,
        photos: record.photos.length ? record.photos : Prisma.DbNull,
        discoveryListingImages: record.discoveryListingImages.length ? record.discoveryListingImages : Prisma.DbNull,
        informationImages: record.informationImages.length ? record.informationImages : Prisma.DbNull,
        status: DiscoveryStatus.DISCOVERED,
      })) });
      for (const record of prepared) {
        if (record.location) await writeDiscoveryLocation(transaction, record.id, record.location);
      }
      await transaction.discoverySource.createMany({ data: prepared.map((record) => ({
        discoveryId: record.id,
        sourceType: record.sourceType,
        externalReference: record.externalReference,
        notes: record.rawType ? `Original Type: ${record.rawType}` : null,
      })) });
      await transaction.auditLog.createMany({ data: prepared.map((record) => ({
        action: "DISCOVERY_IMPORTED",
        entityType: "Discovery",
        entityId: record.id,
        entityLabel: record.propertyName ?? record.name,
        newValue: { finalpointFid: record.finalpointFid, typeName: record.typeName, status: DiscoveryStatus.DISCOVERED },
        metadata: { source: SOURCE_DOCUMENT, sourceRow: record.sourceRow, sourceSha256 },
      })) });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 120_000 });
    console.log(`Imported ${prepared.length} Discoveries atomically into ${DATABASE_NAME}.`);
  } finally {
    await client.$disconnect();
  }
}

function assertDedicatedDatabaseUrl() {
  const value = process.env.DATABASE_URL;
  if (!value) throw new Error("The dedicated development database is not configured.");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("The database configuration is invalid."); }
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== DATABASE_PORT || decodeURIComponent(url.pathname) !== `/${DATABASE_NAME}`) {
    throw new Error("Refusing an unexpected database target.");
  }
}

main().catch((error: unknown) => {
  console.error("Sales handover import failed.");
  if (error instanceof Prisma.PrismaClientKnownRequestError) console.error(`Prisma error code: ${error.code}`);
  else if (error instanceof Error && /^(Use --source|Choose exactly|Sales handover|Matching Sales|Refusing|A mapped|Discovery validation|The dedicated|The database|Name is missing|Duplicate finalpoint|Image|An image|A normal Discovery)/.test(error.message)) console.error(error.message);
  else console.error("An unexpected error occurred; details were withheld to protect database credentials and source data.");
  process.exitCode = 1;
});

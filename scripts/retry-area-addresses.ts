import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { prisma } from "@/lib/db/prisma";
import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import { retryAreaDetection } from "@/server/discovery/area-assignment-management";
import { processNextAreaDetectionJob } from "@/server/discovery/area-detection-worker";
import { getNominatimConfig } from "@/server/discovery/nominatim";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const resume = args.includes("--resume");
const keepRunning = args.includes("--keep-running");
const actorId = args.find((arg) => arg.startsWith("--actor-id="))?.slice("--actor-id=".length);
const expectedCount = Number(args.find((arg) => arg.startsWith("--expected-count="))?.slice("--expected-count=".length));
const receiptPath = resolve("outputs/area-address-recovery-20261102.json");
const batchSize = 30;
let stopping = false;
process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

type Receipt = { version: 1; startedAt: string; ids: string[]; completedThrough: number; finishedAt?: string };

async function main() {
  const rows = await prisma.discovery.findMany({
    where: {
      deletedAt: null, areaId: null,
      OR: [{ areaAssignmentSource: null }, { areaAssignmentSource: "OSM" }],
      areaAssignmentHistory: { some: { reason: "NO_NEPAL_LOCALITY_RESULT" } },
    },
    orderBy: { fid: "asc" }, select: { id: true },
  });
  if (!apply) {
    console.log(JSON.stringify({ eligible: rows.length, batchSize, dryRun: true }));
    return;
  }
  const config = getNominatimConfig();
  if (config.isPublicService && !args.includes("--public-one-time")) throw new Error("Review the one-time public-service workload and supply --public-one-time.");
  if (!actorId) throw new Error("Supply --actor-id for the authorized operator.");
  const user = await prisma.user.findUnique({ where: { id: actorId }, select: authUserSelect });
  if (!user?.isActive) throw new Error("An active authorized operator is required.");
  const actor = toAuthUser(user);
  assertPasswordChangeState(actor);
  assertPermission(actor, "AREA_ADMIN");
  assertPermission(actor, "DISCOVERY_EDIT");

  let receipt: Receipt;
  if (resume) {
    receipt = JSON.parse(await readFile(receiptPath, "utf8")) as Receipt;
    if (receipt.version !== 1 || !Array.isArray(receipt.ids) || receipt.ids.some((id) => typeof id !== "string") ||
        !Number.isInteger(receipt.completedThrough) || receipt.completedThrough < 0 || receipt.completedThrough > receipt.ids.length) throw new Error("Invalid recovery receipt.");
  } else {
    if (!Number.isInteger(expectedCount) || expectedCount !== rows.length) throw new Error(`Review the current eligible count (${rows.length}) before applying.`);
    receipt = { version: 1, startedAt: new Date().toISOString(), ids: rows.map(({ id }) => id), completedThrough: 0 };
    await mkdir(resolve("outputs"), { recursive: true });
    await writeFile(receiptPath, JSON.stringify(receipt, null, 2), { flag: "wx" });
  }
  if (receipt.ids.length > 250) throw new Error("This bounded repair supports at most 250 records; use an approved provider for larger workloads.");
  console.log(JSON.stringify({ event: "started", total: receipt.ids.length, batchSize, resumed: resume }));

  for (let offset = receipt.completedThrough; offset < receipt.ids.length && !stopping; offset += batchSize) {
    const ids = receipt.ids.slice(offset, offset + batchSize);
    for (const id of ids) {
      const current = await prisma.discovery.findFirst({ where: { id, deletedAt: null, areaId: null }, select: { id: true } });
      if (current) await retryAreaDetection(prisma, actor, id);
    }
    console.log(JSON.stringify({ event: "batch_queued", from: offset + 1, through: offset + ids.length, total: receipt.ids.length }));
    let lastReport = 0;
    while (!stopping) {
      const pending = await prisma.discoveryAreaDetectionJob.count({ where: { discoveryId: { in: ids }, status: { in: ["QUEUED", "PROCESSING", "RETRY_WAIT"] } } });
      if (!pending) break;
      await processNextAreaDetectionJob(prisma);
      if (Date.now() - lastReport >= 60_000) {
        const assigned = await prisma.discovery.count({ where: { id: { in: receipt.ids }, areaId: { not: null } } });
        console.log(JSON.stringify({ event: "progress", assigned, total: receipt.ids.length, pendingInBatch: pending, at: new Date().toISOString() }));
        lastReport = Date.now();
      }
      await delay(2_000);
    }
    if (stopping) break;
    receipt.completedThrough = offset + ids.length;
    if (receipt.completedThrough === receipt.ids.length) receipt.finishedAt = new Date().toISOString();
    await writeFile(receiptPath, JSON.stringify(receipt, null, 2));
  }
  if (!stopping) {
    const assigned = await prisma.discovery.count({ where: { id: { in: receipt.ids }, areaId: { not: null } } });
    console.log(JSON.stringify({ event: "completed", assigned, total: receipt.ids.length, unresolved: receipt.ids.length - assigned }));
  }
  // Keep one worker alive for subsequent user saves after the bounded repair.
  while (keepRunning && !stopping) {
    await processNextAreaDetectionJob(prisma);
    await delay(2_000);
  }
}

main().catch((error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "RECOVERY_ERROR";
  console.error(JSON.stringify({ event: "stopped", code, message: error instanceof Error ? error.message.split("\n").at(-1) : "Recovery failed." }));
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());

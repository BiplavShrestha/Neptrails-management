import { setTimeout as delay } from "node:timers/promises";

import { prisma } from "@/lib/db/prisma";
import { processNextAreaDetectionJob } from "@/server/discovery/area-detection-worker";

const pollValue = Number(process.env.AREA_DETECTION_WORKER_POLL_MS ?? 2_000);
const pollMs = Number.isInteger(pollValue) && pollValue >= 500 && pollValue <= 60_000
  ? pollValue
  : 2_000;
let stopping = false;

process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

async function main(): Promise<void> {
  try {
    while (!stopping) {
      const processed = await processNextAreaDetectionJob(prisma);
      if (!processed) await delay(pollMs);
    }
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error
      ? String(error.code).slice(0, 80)
      : "WORKER_ERROR";
    console.error(`Area detection worker stopped (${errorCode}).`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();

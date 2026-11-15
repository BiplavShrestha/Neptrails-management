import { PrismaClient } from "@prisma/client";

import { getPurgeDryRun } from "../src/server/deletion/recoverable-deletion";

async function main() {
  if (!process.argv.includes("--dry-run")) {
    console.error(
      "Actual purge is intentionally unavailable. Run with --dry-run to inspect expired deletion eligibility.",
    );
    process.exitCode = 2;
    return;
  }

  const prisma = new PrismaClient();
  try {
    const result = await getPurgeDryRun(prisma);
    console.log("Deleted Items purge dry run");
    console.log(`Eligible records: ${result.eligibleCount}`);
    console.log(`Eligible groups: ${result.groupCount}`);
    console.log(`Entity types: ${JSON.stringify(result.entityTypes)}`);
    console.log(`Evaluated at: ${result.evaluatedAt.toISOString()}`);
    console.log("No records were deleted.");
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch(() => {
  console.error("Purge dry run failed safely.");
  process.exitCode = 1;
});

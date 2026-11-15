import { prisma } from "@/lib/db/prisma";
import { getCallAudioBucket, getPrivateStorageProvider, listPrivateObjectsRecursively, removePrivateObject } from "@/server/storage/private-storage";

const apply = process.argv.includes("--apply");
if (process.argv.some((arg) => !["--apply", "--dry-run"].includes(arg) && arg.startsWith("--"))) throw new Error("Use --dry-run or --apply.");
if (process.argv.includes("--apply") && process.argv.includes("--dry-run")) throw new Error("Choose only one cleanup mode.");
if (getPrivateStorageProvider() !== "supabase") throw new Error("Staged-object cleanup requires STORAGE_PROVIDER=supabase.");

async function main() {
  const referenced = new Set((await prisma.contactCall.findMany({ select: { storageKey: true } })).map((call) => call.storageKey));
  const objects = await listPrivateObjectsRecursively(getCallAudioBucket(), "staged");
  const cutoff = Date.now() - 48 * 60 * 60_000;
  const candidates = objects.filter((key) => {
    const match = /^staged\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(\d{13})-[0-9a-f-]{36}\.(?:mp3|wav|m4a|ogg|webm)$/.exec(key);
    return Boolean(match && Number(match[1]) < cutoff && !referenced.has(key));
  });
  console.log(`${apply ? "APPLY" : "DRY RUN"}: ${objects.length} staged objects scanned; ${candidates.length} older than 48 hours have no ContactCall row (including recoverable/deleted rows).`);
  if (!apply) return;
  for (const key of candidates) {
    // Recheck all rows immediately before removal. Soft-deleted calls remain in this query and protect their recording.
    const referencedNow = await prisma.contactCall.findUnique({ where: { storageKey: key }, select: { id: true } });
    if (referencedNow) continue;
    await removePrivateObject(getCallAudioBucket(), key);
  }
  console.log("Unreferenced staged objects older than the retention window were removed.");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Staged media cleanup failed."); process.exitCode = 1; }).finally(async () => prisma.$disconnect());

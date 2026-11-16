import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/db/prisma";
import { localImageReference, IMAGE_COLLECTIONS } from "@/lib/discovery-fields";
import { detectAudio, MAX_CALL_AUDIO_BYTES, readCallAudio } from "@/server/calls/audio-storage";
import { getCallAudioBucket, getImageBucket, getPrivateStorageProvider, uploadPrivateObjectIfAbsent } from "@/server/storage/private-storage";

const apply = process.argv.includes("--apply");
if (process.argv.some((arg) => !["--apply", "--dry-run"].includes(arg) && arg.startsWith("--"))) throw new Error("Use --dry-run or --apply.");
if (process.argv.includes("--apply") && process.argv.includes("--dry-run")) throw new Error("Choose only one migration mode.");
if (getPrivateStorageProvider() !== "local") throw new Error("Run migration with STORAGE_PROVIDER=local so media is read from the source folders.");

async function main() {
  const imageRoot = path.resolve(process.env.DISCOVERY_IMAGE_ROOT || path.join(process.cwd(), "storage", "sales"));
  const discoveries = await prisma.discovery.findMany({ select: { photos: true, discoveryListingImages: true, informationImages: true } });
  const imageKeys = new Set<string>();
  for (const discovery of discoveries) {
    for (const collection of IMAGE_COLLECTIONS) {
      const entries = discovery[collection];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const key = localImageReference(entry);
        if (key) imageKeys.add(key);
      }
    }
  }

  const calls = await prisma.contactCall.findMany({ select: { storageKey: true, audioMime: true, audioBytes: true, audioSha256: true } });
  let imageBytes = 0;
  let callBytes = 0;
  for (const key of imageKeys) {
    const filename = path.resolve(imageRoot, key);
    const root = await realpath(imageRoot);
    const source = await realpath(filename);
    if (!source.startsWith(root + path.sep)) throw new Error(`Image reference escaped its source root: ${key}`);
    const info = await stat(source);
    if (!info.isFile() || info.size > 64 * 1024 * 1024) throw new Error(`Image is missing or exceeds the 64 MiB source limit: ${key}`);
    imageBytes += info.size;
    const bytes = await readFile(source);
    const format = await sharp(bytes, { limitInputPixels: 268_402_689, animated: false }).metadata();
    if (format.format !== "jpeg" && format.format !== "png") throw new Error(`Image content is not JPEG or PNG: ${key}`);
  }
  for (const call of calls) {
    if (!/^[0-9a-f-]{36}\.(mp3|wav|m4a|ogg|webm)$/.test(call.storageKey)) throw new Error(`Call recording is not in local-storage format: ${call.storageKey}`);
    if (!Number.isSafeInteger(call.audioBytes) || call.audioBytes < 16 || call.audioBytes > MAX_CALL_AUDIO_BYTES) throw new Error(`Call recording size metadata is invalid: ${call.storageKey}`);
    callBytes += call.audioBytes;
    const bytes = await readCallAudio(call.storageKey);
    const detected = detectAudio(bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (detected.mime !== call.audioMime || bytes.length !== call.audioBytes || sha256 !== call.audioSha256) throw new Error(`Call recording metadata/checksum does not match source bytes: ${call.storageKey}`);
  }
  console.log(`${apply ? "APPLY" : "DRY RUN"}: ${imageKeys.size} distinct image objects (${imageBytes} bytes), ${calls.length} call recordings including recoverable rows (${callBytes} bytes).`);
  if (!apply) return;

  const imageBucket = getImageBucket("r2");
  const callBucket = getCallAudioBucket("r2");
  for (const key of imageKeys) {
    const filename = await realpath(path.resolve(imageRoot, key));
    const bytes = await readFile(filename);
    const format = await sharp(bytes, { limitInputPixels: 268_402_689, animated: false }).metadata();
    const contentType = format.format === "jpeg" ? "image/jpeg" : format.format === "png" ? "image/png" : null;
    if (!contentType) throw new Error(`Image content is not JPEG or PNG: ${key}`);
    await uploadPrivateObjectIfAbsent(imageBucket, key, bytes, contentType, "r2");
  }
  for (const call of calls) {
    const bytes = await readCallAudio(call.storageKey);
    const detected = detectAudio(bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (detected.mime !== call.audioMime || bytes.length !== call.audioBytes || sha256 !== call.audioSha256) throw new Error(`Call recording metadata/checksum does not match source bytes: ${call.storageKey}`);
    await uploadPrivateObjectIfAbsent(callBucket, call.storageKey, bytes, detected.mime, "r2");
  }
  console.log("All referenced objects uploaded additively and compared byte-for-byte. Database rows and references were not changed.");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Private media migration failed."); process.exitCode = 1; }).finally(async () => prisma.$disconnect());

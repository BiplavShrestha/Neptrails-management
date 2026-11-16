import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { IMAGE_COLLECTIONS, localImageReference, type ImageCollection } from "@/lib/discovery-fields";
import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { getImageBucket, getPrivateStorageProvider, PrivateStorageError, readPrivateObject, type PrivateStorageProvider } from "@/server/storage/private-storage";
import type { AuthUser } from "@/server/auth/types";

const MAX_SOURCE_BYTES = 64 * 1024 * 1024; // The reviewed handover includes a 48 MB PNG.

export class DiscoveryImageSourceError extends Error {
  constructor(
    readonly stage: "storage-config" | "storage-read" | "render",
    readonly storageStatus?: number,
  ) {
    super("Discovery image source is unavailable.");
    this.name = "DiscoveryImageSourceError";
  }
}

export async function readDiscoveryImage(
  client: Pick<PrismaClient, "discovery">,
  actor: AuthUser,
  discoveryId: string,
  collection: ImageCollection,
  index: number,
  size: "thumb" | "preview",
  imageRoot = process.env.DISCOVERY_IMAGE_ROOT || path.join(process.cwd(), "storage", "sales"),
): Promise<Buffer> {
  assertPasswordChangeState(actor);
  assertPermission(actor, "DISCOVERY_VIEW");
  if (!IMAGE_COLLECTIONS.includes(collection) || !Number.isInteger(index) || index < 0 || index >= 100 || !["thumb", "preview"].includes(size)) {
    throw new AuthError("VALIDATION_ERROR", "Invalid image request.", 400);
  }
  const record = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: { photos: true, discoveryListingImages: true, informationImages: true },
  });
  if (!record) throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  const entries = record[collection];
  const reference = Array.isArray(entries) ? localImageReference(entries[index]) : null;
  if (!reference) throw imageNotFound();

  let provider: PrivateStorageProvider | undefined;
  let stage: DiscoveryImageSourceError["stage"] = "storage-config";
  try {
    provider = getPrivateStorageProvider();
    let source: string | Buffer;
    if (provider !== "local") {
      const bucket = getImageBucket();
      stage = "storage-read";
      source = await readPrivateObject(bucket, reference, MAX_SOURCE_BYTES);
    } else {
      const root = await realpath(imageRoot);
      const filename = await realpath(path.resolve(root, reference));
      // The request never supplies a filesystem path. Also reject symlink escapes.
      if (!filename.startsWith(root + path.sep)) throw imageNotFound();
      const info = await stat(filename);
      if (!info.isFile() || info.size > MAX_SOURCE_BYTES) throw imageNotFound();
      source = filename;
    }
    stage = "render";
    const image = sharp(source, { limitInputPixels: 268_402_689, animated: false });
    const metadata = await image.metadata();
    if (metadata.format !== "jpeg" && metadata.format !== "png") throw imageNotFound();
    // Small previews strip EXIF and other metadata; original bytes stay private.
    return await image.rotate().resize({ width: size === "thumb" ? 320 : 1600, height: size === "thumb" ? 320 : 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch (error) {
    if (error instanceof AuthError && error.code === "DISCOVERY_IMAGE_NOT_FOUND") throw error;
    if (error instanceof PrivateStorageError && error.status === 404) throw imageNotFound();
    // Keep local path and file failures private, as before. Cloud failures are
    // distinguishable from genuinely missing objects without exposing details.
    if (provider === "local") throw imageNotFound();
    throw new DiscoveryImageSourceError(
      stage,
      error instanceof PrivateStorageError ? error.status : undefined,
    );
  }
}

function imageNotFound() {
  return new AuthError("DISCOVERY_IMAGE_NOT_FOUND", "Image is unavailable.", 404);
}

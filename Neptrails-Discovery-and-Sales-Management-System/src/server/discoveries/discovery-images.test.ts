import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile, open } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import sharp from "sharp";
import type { PrismaClient } from "@prisma/client";
import { GET } from "@/app/api/discoveries/[id]/images/[collection]/[index]/route";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { DiscoveryImageSourceError, readDiscoveryImage } from "./discovery-images";
import { firstDiscoveryImage, localImageReference } from "@/lib/discovery-fields";

const id = "00000000-0000-4000-8000-000000000004";
const actor: AuthUser = { id, name: "Viewer", email: "viewer@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions: ["DISCOVERY_VIEW"] };

function clientFor(value: unknown, deleted = false) {
  return { discovery: { findFirst: async ({ where }: { where: { id: string; deletedAt: null } }) => {
    assert.deepEqual(where, { id, deletedAt: null });
    return deleted ? null : { photos: value, discoveryListingImages: value, informationImages: value };
  } } } as unknown as PrismaClient;
}
const isError = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;

test("local image references reject traversal, external URLs, unsafe formats, and arbitrary JSON", () => {
  for (const value of ["Photos/../private.jpg", "Photos/a/../../private.jpg", "/Photos/a.jpg", "https://evil.example/a.jpg", "Photos/a.svg", "Photos/\\private.jpg", "Photos/a\u0000.jpg", {}]) {
    assert.equal(localImageReference(value), null);
  }
  assert.equal(localImageReference({ url: "Photos/a.jpg" }), "Photos/a.jpg");
  assert.deepEqual(firstDiscoveryImage({ photos: ["Photos/b.jpg"], discoveryListingImages: ["Photos/a.jpg"], informationImages: [] }), { collection: "discoveryListingImages", index: 0 });
  assert.equal(firstDiscoveryImage({ photos: ["Photos/private.jpg"], discoveryListingImages: [], informationImages: ["Photos/private.jpg"] }), null);
});

test("images require authentication, Discovery permission, and completed password change", async () => {
  const response = await GET(new Request(`http://localhost:3000/api/discoveries/${id}/images/photos/0`), { params: Promise.resolve({ id, collection: "photos", index: "0" }) });
  assert.equal(response.status, 401);
  await assert.rejects(readDiscoveryImage(clientFor([]), { ...actor, permissions: [] }, id, "photos", 0, "thumb"), isError("NOT_AUTHORIZED"));
  await assert.rejects(readDiscoveryImage(clientFor([]), { ...actor, mustChangePassword: true }, id, "photos", 0, "thumb"), isError("PASSWORD_CHANGE_REQUIRED"));
  await assert.rejects(readDiscoveryImage(clientFor([], true), actor, id, "photos", 0, "thumb"), isError("DISCOVERY_NOT_FOUND"));
});

test("image service returns bounded previews and safely rejects missing files, symlinks, and oversized inputs", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "discovery-images-"));
  try {
    await mkdir(path.join(root, "Photos"));
    const source = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#26715c" } }).jpeg().toBuffer();
    await writeFile(path.join(root, "Photos/a.jpg"), source);
    const image = await readDiscoveryImage(clientFor(["Photos/a.jpg"]), actor, id, "photos", 0, "thumb", root);
    const meta = await sharp(image).metadata();
    assert.equal(meta.format, "webp"); assert.equal(meta.width, 320); assert.equal(meta.height, 240); assert.equal(meta.exif, undefined);
    await assert.rejects(readDiscoveryImage(clientFor(["Photos/missing.jpg"]), actor, id, "photos", 0, "thumb", root), isError("DISCOVERY_IMAGE_NOT_FOUND"));
    await assert.rejects(readDiscoveryImage(clientFor(["Photos/a.jpg"]), actor, id, "photos", 99, "thumb", root), isError("DISCOVERY_IMAGE_NOT_FOUND"));
    await assert.rejects(readDiscoveryImage(clientFor([]), actor, id, "photos", -1, "thumb", root), isError("VALIDATION_ERROR"));
    await symlink(path.join(root, "Photos/a.jpg"), path.join(root, "Photos/inside.jpg"));
    await mkdir(path.join(root, "nested"));
    await mkdir(path.join(root, "nested/Photos"));
    await symlink(path.join(root, "Photos/a.jpg"), path.join(root, "nested/Photos/outside.jpg"));
    await assert.rejects(readDiscoveryImage(clientFor(["Photos/outside.jpg"]), actor, id, "photos", 0, "thumb", path.join(root, "nested")), isError("DISCOVERY_IMAGE_NOT_FOUND"));
    const large = await open(path.join(root, "Photos/large.jpg"), "w");
    await large.truncate(64 * 1024 * 1024 + 1); await large.close();
    await assert.rejects(readDiscoveryImage(clientFor(["Photos/large.jpg"]), actor, id, "photos", 0, "thumb", root), isError("DISCOVERY_IMAGE_NOT_FOUND"));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("cloud image configuration failures are distinct from missing images", async () => {
  const previousProvider = process.env.STORAGE_PROVIDER;
  const previousAccountId = process.env.R2_ACCOUNT_ID;
  process.env.STORAGE_PROVIDER = "r2";
  process.env.R2_ACCOUNT_ID = "";
  try {
    await assert.rejects(
      readDiscoveryImage(clientFor(["Photos/a.jpg"]), actor, id, "photos", 0, "thumb"),
      (error: unknown) => error instanceof DiscoveryImageSourceError && error.stage === "storage-config",
    );
  } finally {
    if (previousProvider === undefined) delete process.env.STORAGE_PROVIDER;
    else process.env.STORAGE_PROVIDER = previousProvider;
    if (previousAccountId === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = previousAccountId;
  }
});

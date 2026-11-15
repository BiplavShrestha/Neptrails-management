import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createPrivateDownloadUrl, createPrivateUploadUrl, getPrivateStorageProvider, getR2StorageConfig, getSupabaseStorageConfig, readPrivateObject, uploadPrivateObjectIfAbsent } from "./private-storage";

const envKeys = [
  "STORAGE_PROVIDER",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_DISCOVERY_IMAGE_BUCKET",
  "SUPABASE_CALL_AUDIO_BUCKET",
] as const;

const r2EnvKeys = ["STORAGE_PROVIDER", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_DISCOVERY_IMAGE_BUCKET", "R2_CALL_AUDIO_BUCKET"] as const;

async function withR2Settings(check: () => Promise<void> | void) {
  const original = Object.fromEntries(r2EnvKeys.map((key) => [key, process.env[key]]));
  try {
    process.env.STORAGE_PROVIDER = "r2";
    process.env.R2_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
    process.env.R2_ACCESS_KEY_ID = "TEST_ACCESS_KEY";
    process.env.R2_SECRET_ACCESS_KEY = "TEST_SECRET_KEY";
    process.env.R2_DISCOVERY_IMAGE_BUCKET = "private-images";
    process.env.R2_CALL_AUDIO_BUCKET = "private-audio";
    await check();
  } finally {
    for (const key of r2EnvKeys) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function withStorageSettings(
  secretKey: string | undefined,
  legacyKey: string | undefined,
  check: () => Promise<void> | void,
) {
  const original = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  try {
    process.env.STORAGE_PROVIDER = "supabase";
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_DISCOVERY_IMAGE_BUCKET = "images";
    process.env.SUPABASE_CALL_AUDIO_BUCKET = "audio";
    if (secretKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = secretKey;
    if (legacyKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = legacyKey;
    await check();
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("current Supabase secret key uses only the apikey header and takes priority", async () => {
  await withStorageSettings("sb_secret_test123", "a.b.c", async () => {
    let headers: Headers | undefined;
    globalThis.fetch = async (_input, init) => {
      headers = new Headers(init?.headers);
      return Response.json({ token: "test-token" });
    };
    await createPrivateUploadUrl("images", "Photos/test.jpg");
    assert.equal(headers?.get("apikey"), "sb_secret_test123");
    assert.equal(headers?.get("Authorization"), null);
  });
});

test("legacy service_role JWT retains its bearer header", async () => {
  await withStorageSettings(undefined, "a.b.c", async () => {
    let headers: Headers | undefined;
    globalThis.fetch = async (_input, init) => {
      headers = new Headers(init?.headers);
      return Response.json({ token: "test-token" });
    };
    await createPrivateUploadUrl("images", "Photos/test.jpg");
    assert.equal(headers?.get("apikey"), "a.b.c");
    assert.equal(headers?.get("Authorization"), "Bearer a.b.c");
  });
});

test("missing or wrong key format fails closed", async () => {
  await withStorageSettings(undefined, undefined, () => {
    assert.throws(() => getSupabaseStorageConfig(), /not configured/);
  });
  await withStorageSettings("sb_publishable_wrong", undefined, () => {
    assert.throws(() => getSupabaseStorageConfig(), /SUPABASE_SECRET_KEY/);
  });
  await withStorageSettings(undefined, "sb_secret_misplaced", () => {
    assert.throws(() => getSupabaseStorageConfig(), /SUPABASE_SERVICE_ROLE_KEY/);
  });
});

test("R2 configuration requires server credentials and bucket settings", async () => {
  await withR2Settings(() => {
    assert.equal(getPrivateStorageProvider(), "r2");
    assert.equal(getR2StorageConfig().imageBucket, "private-images");
    process.env.R2_DISCOVERY_IMAGE_BUCKET = "private.images";
    assert.throws(() => getR2StorageConfig(), /bucket names/);
    process.env.R2_DISCOVERY_IMAGE_BUCKET = "private-images";
    delete process.env.R2_SECRET_ACCESS_KEY;
    assert.throws(() => getR2StorageConfig(), /not configured/);
  });
});

test("R2 signed call PUT binds object, type, exact length and create-once condition", async () => {
  await withR2Settings(async () => {
    const url = new URL(await createPrivateUploadUrl("private-audio", "staged/a/test.mp3", "audio/mpeg", 123));
    assert.equal(url.origin, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    assert.equal(url.pathname, "/private-audio/staged/a/test.mp3");
    assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
    assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host;if-none-match");
    assert.equal(url.toString().includes("TEST_SECRET_KEY"), false);
    await assert.rejects(createPrivateUploadUrl("private-audio", "staged/a/test.mp3", "text/html", 123), /allowed audio type/);
    await assert.rejects(createPrivateUploadUrl("private-audio", "staged/a/test.mp3", "audio/mpeg", 30 * 1024 * 1024 + 1), /allowed audio type/);
  });
});

test("R2 download links expire within the authorized window", async () => {
  await withR2Settings(async () => {
    const url = new URL(await createPrivateDownloadUrl("private-audio", "staged/a/test.mp3", 900, true));
    assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
    assert.equal(url.searchParams.get("response-content-disposition"), "attachment");
    await assert.rejects(createPrivateDownloadUrl("private-audio", "staged/a/test.mp3", 901), /between 1 and 900/);
  });
});

test("R2 additive uploads use a conditional write and compare an existing object", async () => {
  await withR2Settings(async () => {
    const original = Object.getOwnPropertyDescriptor(S3Client.prototype, "send");
    const bytes = Buffer.from("matching-object");
    let stored = bytes;
    let putSeen = false;
    try {
      Object.defineProperty(S3Client.prototype, "send", { configurable: true, value: async (command: unknown) => {
        if (command instanceof PutObjectCommand) {
          putSeen = true;
          assert.equal(command.input.IfNoneMatch, "*");
          throw { $metadata: { httpStatusCode: 412 } };
        }
        if (command instanceof GetObjectCommand) return { ContentLength: stored.length, Body: Readable.from([stored]) };
        throw new Error("Unexpected S3 operation");
      } });
      assert.equal(await uploadPrivateObjectIfAbsent("private-images", "Photos/a.jpg", bytes, "image/jpeg"), "already-matching");
      assert.equal(putSeen, true);
      stored = Buffer.from("different-object");
      await assert.rejects(uploadPrivateObjectIfAbsent("private-images", "Photos/a.jpg", bytes, "image/jpeg"), /different contents/);
    } finally {
      if (original) Object.defineProperty(S3Client.prototype, "send", original);
      else Reflect.deleteProperty(S3Client.prototype, "send");
    }
  });
});

test("R2 bounded reads close oversized streams before buffering", async () => {
  await withR2Settings(async () => {
    const original = Object.getOwnPropertyDescriptor(S3Client.prototype, "send");
    const body = Readable.from([Buffer.alloc(10)]);
    try {
      Object.defineProperty(S3Client.prototype, "send", { configurable: true, value: async () => ({ ContentLength: 10, Body: body }) });
      await assert.rejects(readPrivateObject("private-audio", "staged/a/test.mp3", 5), /size limit/);
      assert.equal(body.destroyed, true);
    } finally {
      if (original) Object.defineProperty(S3Client.prototype, "send", original);
      else Reflect.deleteProperty(S3Client.prototype, "send");
    }
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import { createPrivateUploadUrl, getSupabaseStorageConfig } from "./private-storage";

const envKeys = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_DISCOVERY_IMAGE_BUCKET",
  "SUPABASE_CALL_AUDIO_BUCKET",
] as const;

async function withStorageSettings(
  secretKey: string | undefined,
  legacyKey: string | undefined,
  check: () => Promise<void> | void,
) {
  const original = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  try {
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

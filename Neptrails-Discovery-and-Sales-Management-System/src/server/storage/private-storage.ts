import "server-only";
import { AuthError } from "@/server/auth/errors";

export type PrivateStorageProvider = "local" | "supabase";

export function getPrivateStorageProvider(): PrivateStorageProvider {
  const value = process.env.STORAGE_PROVIDER?.trim() || "local";
  if (value === "local" || value === "supabase") return value;
  throw new Error("STORAGE_PROVIDER must be local or supabase.");
}

export type SupabaseStorageConfig = {
  url: string;
  apiKey: string;
  keyKind: "secret" | "legacy-service-role";
  imageBucket: string;
  callAudioBucket: string;
};

export function getSupabaseStorageConfig(): SupabaseStorageConfig {
  // This module is imported only from server modules. The secret key has no
  // NEXT_PUBLIC_ prefix and is never returned from an application route.
  if (typeof window !== "undefined") throw new Error("Private storage is server-only.");
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  const legacyServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const imageBucket = process.env.SUPABASE_DISCOVERY_IMAGE_BUCKET?.trim();
  const callAudioBucket = process.env.SUPABASE_CALL_AUDIO_BUCKET?.trim();
  if (!rawUrl || (!secretKey && !legacyServiceRoleKey) || !imageBucket || !callAudioBucket) {
    throw new Error("Supabase private media storage is not configured.");
  }
  if (secretKey && !/^sb_secret_[A-Za-z0-9_-]+$/.test(secretKey)) {
    throw new Error("SUPABASE_SECRET_KEY must be a Supabase secret API key.");
  }
  if (!secretKey && legacyServiceRoleKey && !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(legacyServiceRoleKey)) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY must be a legacy service_role JWT.");
  }
  const parsed = new URL(rawUrl);
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("SUPABASE_URL must be an absolute HTTP(S) project URL without credentials or query parameters.");
  }
  if (![imageBucket, callAudioBucket].every((bucket) => /^[a-z0-9][a-z0-9._-]{0,62}$/.test(bucket))) {
    throw new Error("Supabase bucket names contain unsupported characters.");
  }
  return {
    url: parsed.origin,
    apiKey: secretKey || legacyServiceRoleKey!,
    keyKind: secretKey ? "secret" : "legacy-service-role",
    imageBucket,
    callAudioBucket,
  };
}

export function getImageBucket() { return getSupabaseStorageConfig().imageBucket; }
export function getCallAudioBucket() { return getSupabaseStorageConfig().callAudioBucket; }

export class PrivateStorageError extends Error {
  constructor(readonly status: number, message = "Private storage request failed.") {
    super(message);
    this.name = "PrivateStorageError";
  }
}

const MAX_STORAGE_RESPONSE_BYTES = 64 * 1024 * 1024;

function encodePath(value: string) {
  return value.split("/").map(encodeURIComponent).join("/");
}

function storageUrl(path: string) {
  const config = getSupabaseStorageConfig();
  return new URL(`/storage/v1/${path}`, config.url);
}

async function storageRequest(path: string, init: RequestInit = {}) {
  const config = getSupabaseStorageConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", config.apiKey);
  headers.delete("Authorization");
  if (config.keyKind === "legacy-service-role") headers.set("Authorization", `Bearer ${config.apiKey}`);
  return fetch(storageUrl(path), { ...init, headers, cache: "no-store" });
}

async function boundedBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new PrivateStorageError(413, "Stored media exceeds its size limit.");
  if (!response.body) throw new PrivateStorageError(502);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new PrivateStorageError(413, "Stored media exceeds its size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

export async function createPrivateUploadUrl(bucket: string, objectKey: string): Promise<string> {
  const path = encodePath(objectKey);
  const response = await storageRequest(`object/upload/sign/${encodeURIComponent(bucket)}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upsert: false }),
  });
  if (!response.ok) throw new PrivateStorageError(response.status);
  const value: unknown = await response.json().catch(() => null);
  const token = value && typeof value === "object" && "token" in value && typeof value.token === "string" ? value.token : null;
  if (!token) throw new PrivateStorageError(502);
  const config = getSupabaseStorageConfig();
  const url = new URL(`/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${path}`, config.url);
  url.searchParams.set("token", token);
  return url.toString();
}

export async function createPrivateDownloadUrl(bucket: string, objectKey: string, expiresInSeconds = 900, download = false): Promise<string> {
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > 900) throw new Error("Private download URL lifetime must be between 1 and 900 seconds.");
  const path = encodePath(objectKey);
  const response = await storageRequest(`object/sign/${encodeURIComponent(bucket)}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: expiresInSeconds, ...(download ? { download: true } : {}) }),
  });
  if (!response.ok) throw new PrivateStorageError(response.status);
  const value: unknown = await response.json().catch(() => null);
  const signed = value && typeof value === "object" && "signedURL" in value && typeof value.signedURL === "string" ? value.signedURL
    : value && typeof value === "object" && "signedUrl" in value && typeof value.signedUrl === "string" ? value.signedUrl : null;
  if (!signed) throw new PrivateStorageError(502);
  const config = getSupabaseStorageConfig();
  const url = new URL(signed, config.url);
  if (url.origin !== config.url) throw new PrivateStorageError(502);
  return url.toString();
}

export async function readPrivateObject(bucket: string, objectKey: string, maxBytes: number): Promise<Buffer> {
  const response = await storageRequest(`object/authenticated/${encodeURIComponent(bucket)}/${encodePath(objectKey)}`);
  if (!response.ok) {
    if (response.status === 404) throw new PrivateStorageError(404, "Stored media was not found.");
    throw new PrivateStorageError(response.status);
  }
  return boundedBytes(response, Math.min(maxBytes, MAX_STORAGE_RESPONSE_BYTES));
}

export async function uploadPrivateObjectIfAbsent(bucket: string, objectKey: string, bytes: Buffer, contentType: string): Promise<"uploaded" | "already-matching"> {
  try {
    const existing = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES);
    if (existing.equals(bytes)) return "already-matching";
    throw new Error("A private storage object already exists with different contents.");
  } catch (error) {
    if (!(error instanceof PrivateStorageError) || error.status !== 404) throw error;
  }

  const response = await storageRequest(`object/${encodeURIComponent(bucket)}/${encodePath(objectKey)}`, {
    method: "POST",
    headers: { "Content-Type": contentType, "x-upsert": "false" },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) {
    // A concurrent uploader may have won. Never overwrite; compare the object.
    if (response.status === 409 || response.status === 400) {
      const existing = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES);
      if (existing.equals(bytes)) return "already-matching";
    }
    throw new PrivateStorageError(response.status);
  }
  const saved = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES);
  if (!saved.equals(bytes)) throw new Error("Private storage checksum verification failed.");
  return "uploaded";
}

export async function removePrivateObject(bucket: string, objectKey: string): Promise<void> {
  const response = await storageRequest(`object/${encodeURIComponent(bucket)}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [objectKey] }),
  });
  if (!response.ok && response.status !== 404) throw new PrivateStorageError(response.status);
}

export type ListedStorageObject = { name: string; id: string | null; metadata?: unknown };

export async function listPrivateObjects(bucket: string, prefix: string): Promise<ListedStorageObject[]> {
  const results: ListedStorageObject[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const response = await storageRequest(`object/list/${encodeURIComponent(bucket)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit: pageSize, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!response.ok) throw new PrivateStorageError(response.status);
    const value: unknown = await response.json().catch(() => null);
    if (!Array.isArray(value)) throw new PrivateStorageError(502);
    const page = value.filter((item): item is ListedStorageObject => item && typeof item === "object" && "name" in item && typeof item.name === "string" && (!("id" in item) || item.id === null || typeof item.id === "string"));
    results.push(...page);
    if (page.length < pageSize) return results;
  }
}

export async function listPrivateObjectsRecursively(bucket: string, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  const pending = [prefix.replace(/\/$/, "")];
  while (pending.length) {
    const current = pending.pop()!;
    const children = await listPrivateObjects(bucket, current);
    for (const child of children) {
      if (!child.name || child.name.includes("/") || child.name === "." || child.name === "..") continue;
      const objectKey = `${current}/${child.name}`;
      if (child.id) keys.push(objectKey);
      else pending.push(objectKey);
    }
  }
  return keys;
}

export function mapStorageError(error: unknown): AuthError {
  if (error instanceof PrivateStorageError && error.status === 404) {
    return new AuthError("DISCOVERY_IMAGE_NOT_FOUND", "Private media is unavailable.", 404);
  }
  return new AuthError("AUTHENTICATION_UNAVAILABLE", "Private media is temporarily unavailable.", 503);
}

import "server-only";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AuthError } from "@/server/auth/errors";

export type PrivateStorageProvider = "local" | "supabase" | "r2";

export function getPrivateStorageProvider(): PrivateStorageProvider {
  const value = process.env.STORAGE_PROVIDER?.trim() || "local";
  if (value === "local" || value === "supabase" || value === "r2") return value;
  throw new Error("STORAGE_PROVIDER must be local, supabase, or r2.");
}

export type R2StorageConfig = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  imageBucket: string;
  callAudioBucket: string;
};

export function getR2StorageConfig(): R2StorageConfig {
  if (typeof window !== "undefined") throw new Error("Private storage is server-only.");
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const imageBucket = process.env.R2_DISCOVERY_IMAGE_BUCKET?.trim();
  const callAudioBucket = process.env.R2_CALL_AUDIO_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !imageBucket || !callAudioBucket) {
    throw new Error("Cloudflare R2 private media storage is not configured.");
  }
  if (!/^[a-fA-F0-9]{32}$/.test(accountId)) throw new Error("R2_ACCOUNT_ID must be a 32-character hexadecimal account ID.");
  if (![imageBucket, callAudioBucket].every((bucket) => /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))) {
    throw new Error("R2 bucket names contain unsupported characters.");
  }
  return { accountId, accessKeyId, secretAccessKey, imageBucket, callAudioBucket };
}

let cachedR2Client: S3Client | undefined;
function r2Client() {
  if (cachedR2Client) return cachedR2Client;
  const config = getR2StorageConfig();
  cachedR2Client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return cachedR2Client;
}

function storageProvider(provider?: PrivateStorageProvider): PrivateStorageProvider {
  const selected = provider ?? getPrivateStorageProvider();
  if (selected === "local") throw new Error("A cloud storage provider is required for this operation.");
  return selected;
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

export function getImageBucket(provider?: PrivateStorageProvider) {
  return storageProvider(provider) === "r2" ? getR2StorageConfig().imageBucket : getSupabaseStorageConfig().imageBucket;
}
export function getCallAudioBucket(provider?: PrivateStorageProvider) {
  return storageProvider(provider) === "r2" ? getR2StorageConfig().callAudioBucket : getSupabaseStorageConfig().callAudioBucket;
}

export class PrivateStorageError extends Error {
  constructor(readonly status: number, message = "Private storage request failed.") {
    super(message);
    this.name = "PrivateStorageError";
  }
}

const MAX_STORAGE_RESPONSE_BYTES = 64 * 1024 * 1024;

function r2Status(error: unknown): number {
  if (error && typeof error === "object" && "$metadata" in error) {
    const metadata = error.$metadata;
    if (metadata && typeof metadata === "object" && "httpStatusCode" in metadata && typeof metadata.httpStatusCode === "number") return metadata.httpStatusCode;
  }
  return 502;
}

function r2Error(error: unknown): PrivateStorageError {
  const status = r2Status(error);
  return new PrivateStorageError(status, status === 404 ? "Stored media was not found." : "Private storage request failed.");
}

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

export async function createPrivateUploadUrl(bucket: string, objectKey: string, contentType?: string, contentLength?: number, provider?: PrivateStorageProvider): Promise<string> {
  if (storageProvider(provider) === "r2") {
    if (!contentType || !/^audio\/(?:mpeg|wav|mp4|ogg|webm)$/.test(contentType) || !Number.isSafeInteger(contentLength) || contentLength! < 16 || contentLength! > 30 * 1024 * 1024) {
      throw new Error("R2 signed call uploads require an allowed audio type and size up to 30 MiB.");
    }
    try {
      return await getSignedUrl(r2Client(), new PutObjectCommand({
        Bucket: bucket, Key: objectKey, ContentType: contentType, ContentLength: contentLength, IfNoneMatch: "*",
      }), {
        expiresIn: 900,
        signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
        unhoistableHeaders: new Set(["if-none-match"]),
      });
    } catch (error) { throw r2Error(error); }
  }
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

export async function createPrivateDownloadUrl(bucket: string, objectKey: string, expiresInSeconds = 900, download = false, provider?: PrivateStorageProvider): Promise<string> {
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > 900) throw new Error("Private download URL lifetime must be between 1 and 900 seconds.");
  if (storageProvider(provider) === "r2") {
    try {
      return await getSignedUrl(r2Client(), new GetObjectCommand({
        Bucket: bucket, Key: objectKey, ResponseContentDisposition: download ? "attachment" : "inline",
      }), { expiresIn: expiresInSeconds });
    } catch (error) { throw r2Error(error); }
  }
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

export async function readPrivateObject(bucket: string, objectKey: string, maxBytes: number, provider?: PrivateStorageProvider): Promise<Buffer> {
  if (storageProvider(provider) === "r2") {
    let response;
    try { response = await r2Client().send(new GetObjectCommand({ Bucket: bucket, Key: objectKey })); }
    catch (error) { throw r2Error(error); }
    const limit = Math.min(maxBytes, MAX_STORAGE_RESPONSE_BYTES);
    if (response.ContentLength !== undefined && response.ContentLength > limit) {
      if (response.Body && "destroy" in response.Body && typeof response.Body.destroy === "function") response.Body.destroy();
      throw new PrivateStorageError(413, "Stored media exceeds its size limit.");
    }
    if (!response.Body) throw new PrivateStorageError(502);
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
        length += chunk.byteLength;
        if (length > limit) {
          if ("destroy" in response.Body && typeof response.Body.destroy === "function") response.Body.destroy();
          throw new PrivateStorageError(413, "Stored media exceeds its size limit.");
        }
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof PrivateStorageError) throw error;
      throw r2Error(error);
    }
    return Buffer.concat(chunks, length);
  }
  const response = await storageRequest(`object/authenticated/${encodeURIComponent(bucket)}/${encodePath(objectKey)}`);
  if (!response.ok) {
    if (response.status === 404) throw new PrivateStorageError(404, "Stored media was not found.");
    throw new PrivateStorageError(response.status);
  }
  return boundedBytes(response, Math.min(maxBytes, MAX_STORAGE_RESPONSE_BYTES));
}

export async function uploadPrivateObjectIfAbsent(bucket: string, objectKey: string, bytes: Buffer, contentType: string, provider?: PrivateStorageProvider): Promise<"uploaded" | "already-matching"> {
  if (storageProvider(provider) === "r2") {
    if (bytes.length > MAX_STORAGE_RESPONSE_BYTES) throw new PrivateStorageError(413, "Stored media exceeds its size limit.");
    try {
      await r2Client().send(new PutObjectCommand({
        Bucket: bucket, Key: objectKey, Body: new Uint8Array(bytes), ContentType: contentType, ContentLength: bytes.length, IfNoneMatch: "*",
      }));
    } catch (error) {
      if (![409, 412].includes(r2Status(error))) throw r2Error(error);
      const existing = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES, "r2");
      if (existing.equals(bytes)) return "already-matching";
      throw new Error("A private storage object already exists with different contents.");
    }
    const saved = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES, "r2");
    if (!saved.equals(bytes)) throw new Error("Private storage checksum verification failed.");
    return "uploaded";
  }
  try {
    const existing = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES, "supabase");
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
      const existing = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES, "supabase");
      if (existing.equals(bytes)) return "already-matching";
    }
    throw new PrivateStorageError(response.status);
  }
  const saved = await readPrivateObject(bucket, objectKey, MAX_STORAGE_RESPONSE_BYTES, "supabase");
  if (!saved.equals(bytes)) throw new Error("Private storage checksum verification failed.");
  return "uploaded";
}

export async function removePrivateObject(bucket: string, objectKey: string): Promise<void> {
  if (getPrivateStorageProvider() === "r2") {
    try { await r2Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })); return; }
    catch (error) { throw r2Error(error); }
  }
  const response = await storageRequest(`object/${encodeURIComponent(bucket)}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [objectKey] }),
  });
  if (!response.ok && response.status !== 404) throw new PrivateStorageError(response.status);
}

export type ListedStorageObject = { name: string; id: string | null; metadata?: unknown };

export async function listPrivateObjects(bucket: string, prefix: string): Promise<ListedStorageObject[]> {
  if (getPrivateStorageProvider() === "r2") throw new Error("Use recursive listing for R2 object keys.");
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
  if (getPrivateStorageProvider() === "r2") {
    const keys: string[] = [];
    let continuationToken: string | undefined;
    do {
      let result;
      try { result = await r2Client().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix.replace(/\/$/, "")}/`, ContinuationToken: continuationToken })); }
      catch (error) { throw r2Error(error); }
      for (const item of result.Contents ?? []) if (item.Key) keys.push(item.Key);
      continuationToken = result.IsTruncated ? result.NextContinuationToken : undefined;
      if (result.IsTruncated && !continuationToken) throw new PrivateStorageError(502);
    } while (continuationToken);
    return keys;
  }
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

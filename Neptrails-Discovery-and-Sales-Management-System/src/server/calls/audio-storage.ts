import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, realpath, unlink } from "node:fs/promises";
import path from "node:path";
import { AuthError } from "@/server/auth/errors";
import { getCallAudioBucket, getPrivateStorageProvider, readPrivateObject, removePrivateObject } from "@/server/storage/private-storage";

export const MAX_CALL_AUDIO_BYTES = 30 * 1024 * 1024;
export function detectAudio(bytes: Buffer): { mime: string; extension: string } {
  if (bytes.length < 16 || bytes.length > MAX_CALL_AUDIO_BYTES) throw invalidAudio();
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") return { mime: "audio/wav", extension: "wav" };
  if (bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)) return { mime: "audio/mpeg", extension: "mp3" };
  if (bytes.toString("ascii", 0, 4) === "OggS" && (bytes.subarray(0, 4096).includes(Buffer.from("OpusHead")) || bytes.subarray(0, 4096).includes(Buffer.from("vorbis")))) return { mime: "audio/ogg", extension: "ogg" };
  if (bytes.toString("ascii", 4, 8) === "ftyp" && ["M4A ", "M4B "].includes(bytes.toString("ascii", 8, 12))) return { mime: "audio/mp4", extension: "m4a" };
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) && bytes.subarray(0, 4096).includes(Buffer.from("webm")) && bytes.subarray(0, 65_536).includes(Buffer.from("A_OPUS"))) return { mime: "audio/webm", extension: "webm" };
  throw invalidAudio();
}
function invalidAudio() {
  return new AuthError("VALIDATION_ERROR", "Upload a WAV, MP3, M4A, Ogg or Opus WebM recording, up to 30 MiB. The file must contain a supported audio header.", 400);
}
function configuredRoot() { return path.resolve(process.env.CONTACT_CALL_AUDIO_ROOT || path.join(process.cwd(), "storage", "calls")); }
export async function storeCallAudio(bytes: Buffer) {
  if (getPrivateStorageProvider() !== "local") throw new Error("Supabase call recordings must use the signed direct-upload flow.");
  const { mime, extension } = detectAudio(bytes);
  const root = configuredRoot();
  await mkdir(root, { recursive: true, mode: 0o700 });
  if (await realpath(root) !== root) throw new Error("Call audio root must not contain symlinks.");
  const storageKey = `${randomUUID()}.${extension}`;
  const handle = await open(path.join(root, storageKey), "wx", 0o600);
  try { await handle.writeFile(bytes); } finally { await handle.close(); }
  return { storageKey, audioMime: mime, audioBytes: bytes.length, audioSha256: createHash("sha256").update(bytes).digest("hex") };
}
function audioPath(storageKey: string) {
  if (!/^[0-9a-f-]{36}\.(mp3|wav|m4a|ogg|webm)$/.test(storageKey)) throw new Error("Invalid stored audio identifier.");
  return path.join(configuredRoot(), storageKey);
}
export async function readCallAudio(storageKey: string) {
  if (getPrivateStorageProvider() === "supabase") {
    if (!/^(?:[0-9a-f-]{36}\.(?:mp3|wav|m4a|ogg|webm)|staged\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/\d{13}-[0-9a-f-]{36}\.(?:mp3|wav|m4a|ogg|webm))$/.test(storageKey)) throw new Error("Invalid stored audio identifier.");
    return readPrivateObject(getCallAudioBucket(), storageKey, MAX_CALL_AUDIO_BYTES);
  }
  const filePath = audioPath(storageKey);
  if (await realpath(path.dirname(filePath)) !== path.dirname(filePath)) throw new Error("Invalid call audio root.");
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_CALL_AUDIO_BYTES) throw invalidAudio();
    return await handle.readFile();
  } finally { await handle.close(); }
}
// Only used to clean up this request's unpublished upload if DB insertion fails.
export async function discardUnpublishedAudio(storageKey: string) {
  if (getPrivateStorageProvider() === "supabase") return removePrivateObject(getCallAudioBucket(), storageKey);
  await unlink(audioPath(storageKey));
}

export function audioRange(range: string | null, size: number): { start: number; end: number } | null {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) throw new AuthError("VALIDATION_ERROR", "Unsupported audio range.", 416);
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) throw new AuthError("VALIDATION_ERROR", "Audio range is outside the recording.", 416);
  return { start, end };
}

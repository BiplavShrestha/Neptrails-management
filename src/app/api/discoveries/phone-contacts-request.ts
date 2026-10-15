import { validationError } from "./request";

// Bound both eight-slot snapshots, including multibyte/JSON-escaped descriptions.
export const MAX_PHONE_CONTACT_BODY_BYTES = 96 * 1024;
export async function readContactsBody(request: Request): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PHONE_CONTACT_BODY_BYTES) { await reader.cancel(); throw validationError("Contact details are too large."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return null; }
}

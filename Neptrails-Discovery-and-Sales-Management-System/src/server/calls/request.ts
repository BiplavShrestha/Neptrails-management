import { AuthError } from "@/server/auth/errors";

export async function readBoundedBody(request: Request | Response, maximum = 1_048_576): Promise<Buffer> {
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maximum) throw tooLarge();
  if (!request.body) throw new AuthError("VALIDATION_ERROR", "A request body is required.", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); throw tooLarge(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}
export async function readCallJson(request: Request): Promise<unknown> {
  const body = await readBoundedBody(request);
  try { return JSON.parse(body.toString("utf8")); }
  catch { throw new AuthError("VALIDATION_ERROR", "Enter a valid JSON object.", 400); }
}
function tooLarge() { return new AuthError("VALIDATION_ERROR", "The submitted recording or text exceeds the size limit.", 413); }

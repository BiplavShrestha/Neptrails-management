import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { assertPermission } from "@/server/auth/current-user";
import { activeCallDiscovery, applyCallExtraction, authorizeCalls, callMetadataSchema, createCall, getCall, getCallAudioMetadata, listCalls, saveExtraction, saveTranscript, undoCallChanges } from "@/server/calls/contact-calls";
import { audioRange, discardUnpublishedAudio, MAX_CALL_AUDIO_BYTES, readCallAudio, storeCallAudio } from "@/server/calls/audio-storage";
import { readBoundedBody, readCallJson } from "@/server/calls/request";
import { transcribeCall } from "@/server/calls/transcribe-call";
import { extractCall } from "@/server/calls/extract-call";
import { softDeleteEntity } from "@/server/deletion/recoverable-deletion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
type Context = { params: Promise<{ id: string; path?: string[] }> };
const identifier = z.string().uuid();
const undoSchema = z.object({ changeSetId: identifier, confirmed: z.literal(true) }).strict();
function id(value: string) {
  if (!identifier.safeParse(value).success) throw new AuthError("VALIDATION_ERROR", "Invalid call or Discovery identifier.", 400);
  return value;
}
function notFound() { return new AuthError("CONTACT_CALL_NOT_FOUND", "Call action was not found.", 404); }

export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    authorizeCalls(actor);
    const params = await context.params; const discoveryId = id(params.id); const path = params.path ?? [];
    if (!path.length) return noStoreJson(await listCalls(prisma, actor, discoveryId, Number(new URL(request.url).searchParams.get("page") || "1")));
    const callId = id(path[0]);
    if (path.length === 1) return noStoreJson(await getCall(prisma, actor, discoveryId, callId));
    if (path.length === 2 && path[1] === "audio") {
      if (new URL(request.url).searchParams.get("download") === "1") assertPermission(actor, "EXPORT_DATA");
      const call = await getCallAudioMetadata(prisma, actor, discoveryId, callId);
      const bytes = await readCallAudio(call.storageKey);
      if (bytes.length !== call.audioBytes || createHash("sha256").update(bytes).digest("hex") !== call.audioSha256) throw new Error("Recording integrity mismatch.");
      await getCallAudioMetadata(prisma, actor, discoveryId, callId);
      const headers: Record<string, string> = { "Content-Type": call.audioMime, "Cache-Control": "private, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "Content-Disposition": `${new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="call-${call.id}.${call.storageKey.split(".").at(-1)}"` };
      const range = audioRange(request.headers.get("range"), bytes.length);
      if (range) { headers["Content-Range"] = `bytes ${range.start}-${range.end}/${bytes.length}`; headers["Content-Length"] = String(range.end - range.start + 1); return new Response(new Uint8Array(bytes.subarray(range.start, range.end + 1)), { status: 206, headers }); }
      headers["Content-Length"] = String(bytes.length);
      return new Response(new Uint8Array(bytes), { headers });
    }
    throw notFound();
  } catch (error) { return authErrorResponse(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    authorizeCalls(actor, "CONTACT_DELETE");
    const params = await context.params;
    const discoveryId = id(params.id);
    const path = params.path ?? [];
    if (path.length !== 1) throw notFound();
    const callId = id(path[0]);
    if (!z.object({ confirmed: z.literal(true) }).strict().safeParse(await readCallJson(request)).success) {
      throw new AuthError("VALIDATION_ERROR", "Confirm moving this recording to Deleted Items.", 400);
    }
    return noStoreJson({ deletion: await softDeleteEntity(prisma, actor, { entityType: "ContactCall", entityId: callId, discoveryId }) });
  } catch (error) { return authErrorResponse(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    authorizeCalls(actor, "CONTACT_CREATE");
    const params = await context.params; const discoveryId = id(params.id); const path = params.path ?? [];
    if (!path.length) {
      await activeCallDiscovery(prisma, discoveryId);
      const bytes = await readBoundedBody(request, MAX_CALL_AUDIO_BYTES + 65_536);
      let form: FormData;
      try { form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData(); }
      catch { throw new AuthError("VALIDATION_ERROR", "Choose an audio file and complete the call information.", 400); }
      if ([...form.keys()].some((key) => !["audio", "metadata"].includes(key)) || form.getAll("audio").length !== 1 || form.getAll("metadata").length !== 1) throw new AuthError("VALIDATION_ERROR", "Upload one audio file and one call information form.", 400);
      const file = form.get("audio"); const rawMetadata = form.get("metadata");
      if (!(file instanceof File) || typeof rawMetadata !== "string") throw new AuthError("VALIDATION_ERROR", "An audio file and call information are required.", 400);
      let metadata: unknown;
      try { metadata = JSON.parse(rawMetadata); } catch { throw new AuthError("VALIDATION_ERROR", "Invalid call information.", 400); }
      const parsed = callMetadataSchema.safeParse(metadata);
      if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Confirm consent and supply the call date, direction and consent details.", 400);
      const audio = await storeCallAudio(Buffer.from(await file.arrayBuffer()));
      try { return noStoreJson(await createCall(prisma, actor, discoveryId, parsed.data, audio), 201); }
      catch (error) { await discardUnpublishedAudio(audio.storageKey).catch(() => {}); throw error; }
    }
    const callId = id(path[0]);
    if (path.length !== 2) throw notFound();
    const body = await readCallJson(request);
    switch (path[1]) {
      case "extract": return noStoreJson(await extractCall(prisma, actor, discoveryId, callId, body));
      case "transcribe": return noStoreJson(await transcribeCall(prisma, actor, discoveryId, callId, body));
      case "transcripts": return noStoreJson(await saveTranscript(prisma, actor, discoveryId, callId, body), 201);
      case "extractions": return noStoreJson(await saveExtraction(prisma, actor, discoveryId, callId, body), 201);
      case "apply": return noStoreJson(await applyCallExtraction(prisma, actor, discoveryId, callId, body));
      case "undo": {
        const parsed = undoSchema.safeParse(body);
        if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Confirm which change set to revert.", 400);
        return noStoreJson(await undoCallChanges(prisma, actor, discoveryId, callId, parsed.data.changeSetId));
      }
      default: throw notFound();
    }
  } catch (error) { return authErrorResponse(error); }
}

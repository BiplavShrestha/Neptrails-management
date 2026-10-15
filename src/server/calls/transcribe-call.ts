import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { transcribeInputSchema } from "@/lib/contact-call-contract";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { readCallAudio } from "./audio-storage";
import { authorizeCalls, mutation, requireCall, transcriptionSelect } from "./contact-calls";
import { GROQ_MAX_AUDIO_BYTES, GROQ_TRANSCRIPTION_MODEL, GroqTranscriptionError, TRANSCRIPTION_LEASE_MS, groqTranscriptionConfig, transcribeWithGroq } from "./groq-transcription";

function conflict(message: string) { return new AuthError("CONTACT_CALL_CONFLICT", message, 409); }

export async function transcribeCall(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, input: unknown, fetcher: typeof fetch = fetch) {
  authorizeCalls(actor, "CONTACT_CREATE", "EXPORT_DATA");
  const parsed = transcribeInputSchema.safeParse(input);
  if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Confirm external audio processing and select a valid language and transcript version.", 400);
  const data = parsed.data;
  const config = groqTranscriptionConfig();
  if (!config.enabled) throw new AuthError("CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE", config.reason, 503);

  const reservation = await mutation(client, actor, discoveryId, ["CONTACT_CREATE", "EXPORT_DATA"], async (tx) => {
    const call = await requireCall(tx, discoveryId, callId);
    if (call.audioBytes > GROQ_MAX_AUDIO_BYTES) throw new AuthError("VALIDATION_ERROR", "This recording exceeds Groq's 25 MB free-tier limit. It is preserved; use a shorter recording or manual transcription.", 413);
    const previous = await tx.contactCallTranscription.findUnique({ where: { id: data.requestId } });
    if (previous) {
      if (previous.callId !== callId || previous.createdById !== actor.id || previous.baseVersion !== data.expectedVersion || previous.requestedLanguage !== data.language) throw conflict("This request identifier belongs to a different transcription request.");
      return { call, shouldSend: false, requestId: previous.id };
    }
    const latest = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" }, select: { version: true } });
    if ((latest?.version ?? 0) !== data.expectedVersion) throw conflict("A newer transcript was saved. Reload before requesting transcription.");
    const now = new Date();
    const lastAttempt = await tx.contactCallTranscription.findFirst({ where: { callId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (lastAttempt && ((lastAttempt.status === "PROCESSING" && lastAttempt.expiresAt > now) ||
      (lastAttempt.status === "SUCCEEDED" && !lastAttempt.acceptedTranscriptId && lastAttempt.baseVersion === data.expectedVersion && lastAttempt.requestedLanguage === data.language))) {
      return { call, shouldSend: false, requestId: lastAttempt.id };
    }
    // Shared reservation lock keeps local request caps safe across server instances.
    // Groq enforces its account-wide audio quotas; a Free Plan account is mandatory.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'groq-free-transcription'}, 0))`;
    if (await tx.contactCallTranscription.findFirst({ where: { retryAt: { gt: now } } })) throw new AuthError("CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE", "Groq requested a cooldown. Wait before manually trying again; there is no paid fallback.", 429);
    const minuteCount = await tx.contactCallTranscription.count({ where: { createdAt: { gt: new Date(now.getTime() - 60_000) } } });
    const dayCount = await tx.contactCallTranscription.count({ where: { createdAt: { gt: new Date(now.getTime() - 86_400_000) } } });
    if (minuteCount >= 20 || dayCount >= 2_000) throw new AuthError("CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE", "The application's free-plan request limit has been reached. Try later; no paid fallback is available.", 429);
    await tx.contactCallTranscription.create({ data: {
      id: data.requestId, callId, baseVersion: data.expectedVersion, requestedLanguage: data.language,
      model: GROQ_TRANSCRIPTION_MODEL, status: "PROCESSING", expiresAt: new Date(now.getTime() + TRANSCRIPTION_LEASE_MS), createdById: actor.id,
    } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "CONTACT_CALL_TRANSCRIPTION_REQUESTED", entityType: "ContactCall", entityId: callId,
      metadata: { discoveryId, requestId: data.requestId, provider: "GROQ", model: GROQ_TRANSCRIPTION_MODEL, freePlanConfirmed: true, externalProcessingConfirmed: true } } });
    return { call, shouldSend: true, requestId: data.requestId };
  });
  const resultState = () => mutation(client, actor, discoveryId, ["CONTACT_CREATE", "EXPORT_DATA"], async (tx) => {
    await requireCall(tx, discoveryId, callId);
    return { config: groqTranscriptionConfig(), latest: await tx.contactCallTranscription.findUniqueOrThrow({ where: { id: reservation.requestId }, select: transcriptionSelect }) };
  });
  if (!reservation.shouldSend) return resultState();

  // Never hold a DB transaction open during a network request. A persisted lease
  // prevents duplicate submissions, including after a browser disconnect.
  try {
    const bytes = await readCallAudio(reservation.call.storageKey);
    if (bytes.length !== reservation.call.audioBytes || createHash("sha256").update(bytes).digest("hex") !== reservation.call.audioSha256) throw new GroqTranscriptionError("INVALID_AUDIO");
    // Recheck authorization/deletion after disk I/O, before disclosing the audio.
    await mutation(client, actor, discoveryId, ["CONTACT_CREATE", "EXPORT_DATA"], async (tx) => {
      await requireCall(tx, discoveryId, callId);
      const attempt = await tx.contactCallTranscription.findUnique({ where: { id: data.requestId }, select: { status: true } });
      if (attempt?.status !== "PROCESSING") throw conflict("This transcription request is no longer active. Reload the recording.");
    });
    const result = await transcribeWithGroq({ bytes, mime: reservation.call.audioMime, extension: reservation.call.storageKey.split(".").at(-1)! }, data.language, fetcher);
    await mutation(client, actor, discoveryId, ["CONTACT_CREATE", "EXPORT_DATA"], async (tx) => {
      await requireCall(tx, discoveryId, callId);
      const updated = await tx.contactCallTranscription.updateMany({ where: { id: data.requestId, status: "PROCESSING", expiresAt: { gt: new Date() } }, data: {
        status: "SUCCEEDED", text: result.text, language: result.language || (data.language === "auto" ? "Auto-detected" : data.language), finishedAt: new Date(),
      } });
      if (updated.count !== 1) throw conflict("The request expired. Reload before deciding whether to retry.");
      await tx.auditLog.create({ data: { actorId: actor.id, action: "CONTACT_CALL_TRANSCRIPTION_COMPLETED", entityType: "ContactCall", entityId: callId, metadata: { discoveryId, requestId: data.requestId } } });
    });
  } catch (error) {
    const code = error instanceof GroqTranscriptionError ? error.code : "PROVIDER_ERROR";
    const retryAt = error instanceof GroqTranscriptionError && error.retryAfterSeconds > 0 ? new Date(Date.now() + error.retryAfterSeconds * 1000) : null;
    // Only technical status is recorded here. Never store provider errors, keys,
    // or return drafts to an actor whose permission was revoked mid-request.
    await client.contactCallTranscription.updateMany({ where: { id: data.requestId, status: "PROCESSING" }, data: { status: "FAILED", errorCode: code, retryAt, finishedAt: new Date() } });
    if (error instanceof AuthError) throw error;
  }
  return resultState();
}

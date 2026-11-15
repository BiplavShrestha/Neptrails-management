import type { PrismaClient } from "@prisma/client";
import { extractInputSchema } from "@/lib/contact-call-contract";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";
import { authorizeCalls, extractionRequestSelect, mutation, requireCall } from "./contact-calls";
import { EXTRACTION_LEASE_MS, EXTRACTION_PROMPT_VERSION, GROQ_EXTRACTION_MODEL, GroqExtractionError, MAX_EXTRACTION_TRANSCRIPT_BYTES, extractWithGroq, groqExtractionConfig } from "./groq-extraction";

const permissions = ["CONTACT_CREATE", "EXPORT_DATA"];
function conflict(message: string) { return new AuthError("CONTACT_CALL_CONFLICT", message, 409); }

export async function extractCall(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, input: unknown, fetcher: typeof fetch = fetch) {
  authorizeCalls(actor, ...permissions);
  const parsed = extractInputSchema.safeParse(input);
  if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Confirm external text processing and select the saved transcript.", 400);
  const data = parsed.data;
  const config = groqExtractionConfig();
  if (!config.enabled) throw new AuthError("CONTACT_CALL_EXTRACTION_UNAVAILABLE", config.reason, 503);
  const reservation = await mutation(client, actor, discoveryId, permissions, async (tx) => {
    await requireCall(tx, discoveryId, callId);
    const transcript = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" } });
    if (!transcript || transcript.id !== data.transcriptId) throw conflict("Extract from the latest saved transcript. Reload the recording.");
    if (Buffer.byteLength(transcript.text, "utf8") > MAX_EXTRACTION_TRANSCRIPT_BYTES) throw new AuthError("VALIDATION_ERROR", "This saved transcript exceeds the 12,000-byte automatic extraction limit. Use manual import; the full conversation remains unchanged.", 413);
    const previous = await tx.contactCallExtractionRequest.findUnique({ where: { id: data.requestId } });
    if (previous && (previous.transcriptId !== transcript.id || previous.createdById !== actor.id)) throw conflict("This request identifier belongs to another extraction request.");
    const now = new Date();
    const reusable = previous ?? await tx.contactCallExtractionRequest.findFirst({
      where: { transcriptId: transcript.id, OR: [{ status: "PROCESSING", expiresAt: { gt: now } }, ...(data.regenerate ? [] : [{ status: "SUCCEEDED" }])] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (reusable) return { shouldSend: false, requestId: reusable.id, transcript, baseExtractionId: null };
    // DB-backed caps apply across server instances; Groq enforces actual tokens
    // and organization quotas. A local flag cannot enforce the billing plan.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'groq-free-extraction'}, 0))`;
    if (await tx.contactCallExtractionRequest.findFirst({ where: { retryAt: { gt: now } } })) throw new AuthError("CONTACT_CALL_EXTRACTION_UNAVAILABLE", "Groq requested a cooldown. Wait before trying manually; no paid fallback is available.", 429);
    const minuteCount = await tx.contactCallExtractionRequest.count({ where: { createdAt: { gt: new Date(now.getTime() - 60_000) } } });
    const dayCount = await tx.contactCallExtractionRequest.count({ where: { createdAt: { gt: new Date(now.getTime() - 86_400_000) } } });
    if (minuteCount >= 5 || dayCount >= 100) throw new AuthError("CONTACT_CALL_EXTRACTION_UNAVAILABLE", "The application's extraction limit (5/minute, 100/rolling day) is reached. Try later; no paid fallback is available.", 429);
    const base = await tx.contactCallExtraction.findFirst({ where: { transcriptId: transcript.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
    await tx.contactCallExtractionRequest.create({ data: { id: data.requestId, transcriptId: transcript.id, model: GROQ_EXTRACTION_MODEL, status: "PROCESSING", expiresAt: new Date(now.getTime() + EXTRACTION_LEASE_MS), createdById: actor.id } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "CONTACT_CALL_EXTRACTION_REQUESTED", entityType: "ContactCall", entityId: callId,
      metadata: { discoveryId, transcriptId: transcript.id, requestId: data.requestId, provider: "GROQ", model: GROQ_EXTRACTION_MODEL, promptVersion: EXTRACTION_PROMPT_VERSION, freePlanConfirmed: true, externalProcessingConfirmed: true } } });
    return { shouldSend: true, requestId: data.requestId, transcript, baseExtractionId: base?.id ?? null };
  });
  const resultState = () => mutation(client, actor, discoveryId, permissions, async (tx) => {
    await requireCall(tx, discoveryId, callId);
    return { config: groqExtractionConfig(), latest: await tx.contactCallExtractionRequest.findUniqueOrThrow({ where: { id: reservation.requestId }, select: extractionRequestSelect }) };
  });
  if (!reservation.shouldSend) return resultState();
  try {
    // Recheck after admission, just before sending transcript data externally.
    await mutation(client, actor, discoveryId, permissions, async (tx) => {
      await requireCall(tx, discoveryId, callId);
      const attempt = await tx.contactCallExtractionRequest.findUniqueOrThrow({ where: { id: data.requestId } });
      if (attempt.status !== "PROCESSING" || attempt.expiresAt <= new Date()) throw conflict("This extraction request is no longer active. Reload the recording.");
    });
    const result = await extractWithGroq(reservation.transcript.text, fetcher);
    // Only validated suggestions and their provenance are saved, atomically.
    // No Discovery fields, contact logs, tasks or workflow states are written.
    await mutation(client, actor, discoveryId, permissions, async (tx) => {
      await requireCall(tx, discoveryId, callId);
      const latest = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" }, select: { id: true } });
      if (latest?.id !== data.transcriptId) throw conflict("The transcript changed. Extract from its latest saved revision.");
      const current = await tx.contactCallExtraction.findFirst({ where: { transcriptId: data.transcriptId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
      if ((current?.id ?? null) !== reservation.baseExtractionId) throw conflict("Another extraction was imported while Groq was working. Reload to review it.");
      const updated = await tx.contactCallExtractionRequest.updateMany({ where: { id: data.requestId, status: "PROCESSING", expiresAt: { gt: new Date() } }, data: { status: "SUCCEEDED", finishedAt: new Date() } });
      if (updated.count !== 1) throw conflict("This extraction request expired or was cancelled. Reload the recording.");
      const extraction = await tx.contactCallExtraction.create({ data: { transcriptId: data.transcriptId, result, createdById: actor.id }, select: { id: true } });
      await tx.contactCallExtractionRequest.update({ where: { id: data.requestId }, data: { extractionId: extraction.id } });
      await tx.auditLog.create({ data: { actorId: actor.id, action: "CONTACT_CALL_EXTRACTION_COMPLETED", entityType: "ContactCall", entityId: callId,
        metadata: { discoveryId, transcriptId: data.transcriptId, extractionId: extraction.id, requestId: data.requestId, factCount: result.facts.length } } });
    });
  } catch (error) {
    const code = error instanceof GroqExtractionError ? error.code : error instanceof AuthError ? "REQUEST_CHANGED" : "PROVIDER_ERROR";
    const retryAt = error instanceof GroqExtractionError && error.retryAfterSeconds > 0 ? new Date(Date.now() + error.retryAfterSeconds * 1000) : null;
    await client.contactCallExtractionRequest.updateMany({ where: { id: data.requestId, status: "PROCESSING" }, data: { status: "FAILED", errorCode: code, retryAt, finishedAt: new Date() } });
    if (error instanceof AuthError) throw error;
  }
  return resultState();
}

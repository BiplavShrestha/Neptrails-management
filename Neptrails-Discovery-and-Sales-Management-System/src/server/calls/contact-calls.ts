import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  applyInputSchema, callFieldValue, extractionInputSchema, extractionSchema, planCallChanges,
  transcriptInputSchema, type CallChange,
} from "@/lib/contact-call-contract";
import { readPhoneContacts, setPhoneContactValue, type PhoneContactSlot, type PhoneContactPart } from "@/lib/discovery-phone-contacts";
import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";
import { groqTranscriptionConfig } from "./groq-transcription";
import { groqExtractionConfig, validateExtractionEvidence } from "./groq-extraction";

const person = { select: { id: true, name: true } } as const;
const snapshotSelect = { id: true, name: true, propertyName: true, ownerContactName: true, address: true, details: true, phone: true, phoneContacts: true, updatedAt: true } as const;
const callSelect = { id: true, calledAt: true, contactName: true, direction: true, audioBytes: true, createdAt: true, createdBy: person, consentNote: true, consentAt: true } as const;
const changeSetSelect = { id: true, changes: true, decisions: true, appliedAt: true, undoUntil: true, recoveryUntil: true, revertedAt: true, appliedBy: person, revertedBy: person } as const;
export const transcriptionSelect = {
  id: true, baseVersion: true, requestedLanguage: true, model: true, status: true, text: true, language: true, errorCode: true,
  retryAt: true, createdAt: true, expiresAt: true, acceptedTranscriptId: true,
} as const;
export const extractionRequestSelect = {
  id: true, transcriptId: true, model: true, status: true, errorCode: true, retryAt: true,
  createdAt: true, expiresAt: true, extractionId: true,
} as const;
export const callMetadataSchema = z.object({
  calledAt: z.iso.datetime({ offset: true }), contactName: z.string().trim().max(500),
  direction: z.enum(["OUTGOING", "INCOMING"]), consentConfirmed: z.literal(true),
  consentNote: z.string().trim().min(1).max(1_000), consentAt: z.iso.datetime({ offset: true }),
}).strict();

export function authorizeCalls(actor: AuthUser, ...permissions: string[]) {
  assertPasswordChangeState(actor);
  for (const permission of ["DISCOVERY_VIEW", "CONTACT_VIEW", ...permissions]) assertPermission(actor, permission);
}
async function currentActor(tx: Prisma.TransactionClient, actor: AuthUser, permissions: string[]) {
  const record = await tx.user.findUnique({ where: { id: actor.id }, select: authUserSelect });
  if (!record?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  const current = toAuthUser(record); authorizeCalls(current, ...permissions); return current;
}
export async function activeCallDiscovery(client: Pick<PrismaClient, "discovery">, discoveryId: string) {
  const discovery = await client.discovery.findFirst({ where: { id: discoveryId, deletedAt: null }, select: snapshotSelect });
  if (!discovery) throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  return discovery;
}
export async function requireCall(client: Pick<PrismaClient, "contactCall">, discoveryId: string, callId: string) {
  const call = await client.contactCall.findFirst({ where: { id: callId, discoveryId, deletedAt: null } });
  if (!call) throw new AuthError("CONTACT_CALL_NOT_FOUND", "Call was not found for this Discovery.", 404);
  return call;
}
function invalid(message: string) { return new AuthError("VALIDATION_ERROR", message, 400); }
function conflict(message: string) { return new AuthError("CONTACT_CALL_CONFLICT", message, 409); }
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message || "Invalid call information.");
  return parsed.data;
}
async function audit(tx: Prisma.TransactionClient, actor: AuthUser, action: string, id: string, metadata: Prisma.InputJsonObject) {
  await tx.auditLog.create({ data: { actorId: actor.id, action, entityType: "ContactCall", entityId: id, metadata } });
}
export async function mutation<T>(client: PrismaClient, actor: AuthUser, discoveryId: string, permissions: string[], work: (tx: Prisma.TransactionClient, current: AuthUser) => Promise<T>) {
  authorizeCalls(actor, ...permissions);
  try {
    return await client.$transaction(async (tx) => {
      await acquireDiscoveryLifecycleLock(tx, discoveryId);
      const current = await currentActor(tx, actor, permissions);
      await activeCallDiscovery(tx, discoveryId);
      return work(tx, current);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 15_000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) throw conflict("This call or Discovery changed during the operation. Reload and review again.");
    throw error;
  }
}

export async function listCalls(client: PrismaClient, actor: AuthUser, discoveryId: string, page = 1) {
  authorizeCalls(actor); await activeCallDiscovery(client, discoveryId);
  if (!Number.isInteger(page) || page < 1 || page > 10_000) throw invalid("Invalid page.");
  const rows = await client.contactCall.findMany({
    where: { discoveryId, deletedAt: null }, select: { ...callSelect, transcripts: { orderBy: { version: "desc" }, take: 1, select: {
      version: true, extractions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { changeSet: { select: { revertedAt: true } } } },
    } } }, orderBy: [{ calledAt: "desc" }, { id: "desc" }], skip: (page - 1) * 20, take: 21,
  });
  return { hasMore: rows.length > 20, calls: rows.slice(0, 20).map(({ transcripts, ...call }) => {
    const latest = transcripts[0]; const extraction = latest?.extractions[0];
    return { ...call, transcriptVersion: latest?.version ?? 0, stage: !latest ? "Waiting for transcript" : !extraction ? "Waiting for extraction" : !extraction.changeSet ? "Review required" : extraction.changeSet.revertedAt ? "Reverted" : "Reviewed" };
  }) };
}
export async function getCall(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string) {
  authorizeCalls(actor); const discovery = await activeCallDiscovery(client, discoveryId);
  await requireCall(client, discoveryId, callId);
  const call = await client.contactCall.findUniqueOrThrow({ where: { id: callId }, select: callSelect });
  const transcripts = await client.contactCallTranscript.findMany({ where: { callId }, orderBy: { version: "desc" }, take: 10, select: { id: true, version: true, text: true, language: true, method: true, createdAt: true, createdBy: person } });
  const extractions = await client.contactCallExtraction.findMany({ where: { transcriptId: { in: transcripts.map((t) => t.id) } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select: { id: true, transcriptId: true, result: true, createdAt: true, createdBy: person, changeSet: { select: changeSetSelect } } });
  const latest = extractions.find((e) => e.transcriptId === transcripts[0]?.id);
  const transcription = { config: groqTranscriptionConfig(), latest: await client.contactCallTranscription.findFirst({ where: { callId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: transcriptionSelect }) };
  const automaticExtraction = { config: groqExtractionConfig(), latest: transcripts[0] ? await client.contactCallExtractionRequest.findFirst({ where: { transcriptId: transcripts[0].id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: extractionRequestSelect }) : null };
  return { call: { ...call, transcriptVersion: transcripts[0]?.version ?? 0, stage: !transcripts.length ? "Waiting for transcript" : !latest ? "Waiting for extraction" : !latest.changeSet ? "Review required" : latest.changeSet.revertedAt ? "Reverted" : "Reviewed" }, transcripts, extractions, discovery, transcription, automaticExtraction };
}
export async function getCallAudioMetadata(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string) {
  authorizeCalls(actor); await activeCallDiscovery(client, discoveryId); return requireCall(client, discoveryId, callId);
}
export async function createCall(client: PrismaClient, actor: AuthUser, discoveryId: string, input: unknown, audio: { storageKey: string; audioMime: string; audioBytes: number; audioSha256: string }) {
  const metadata = parse(callMetadataSchema, input);
  return mutation(client, actor, discoveryId, ["CONTACT_CREATE"], async (tx) => {
    const calledAt = new Date(metadata.calledAt);
    const consentAt = new Date(metadata.consentAt);
    const existing = await tx.contactCall.findUnique({ where: { storageKey: audio.storageKey }, select: {
      id: true, discoveryId: true, createdById: true, calledAt: true, contactName: true, direction: true,
      consentNote: true, consentAt: true, audioMime: true, audioBytes: true, audioSha256: true, deletedAt: true,
    } });
    if (existing) {
      const sameUpload = existing.discoveryId === discoveryId && existing.createdById === actor.id &&
        existing.calledAt.getTime() === calledAt.getTime() && existing.contactName === (metadata.contactName || null) &&
        existing.direction === metadata.direction && existing.consentNote === metadata.consentNote &&
        existing.consentAt.getTime() === consentAt.getTime() && existing.audioMime === audio.audioMime &&
        existing.audioBytes === audio.audioBytes && existing.audioSha256 === audio.audioSha256;
      if (!sameUpload || existing.deletedAt) throw conflict("This upload key is already attached to a different or deleted call.");
      return { id: existing.id };
    }
    const call = await tx.contactCall.create({ data: { discoveryId, ...audio, calledAt: new Date(metadata.calledAt), contactName: metadata.contactName || null, direction: metadata.direction, consentNote: metadata.consentNote, consentAt: new Date(metadata.consentAt), createdById: actor.id }, select: { id: true } });
    await audit(tx, actor, "CONTACT_CALL_UPLOADED", call.id, { discoveryId, audioBytes: audio.audioBytes, audioMime: audio.audioMime });
    return call;
  });
}
export async function saveTranscript(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, input: unknown) {
  const data = parse(transcriptInputSchema, input);
  return mutation(client, actor, discoveryId, ["CONTACT_CREATE"], async (tx) => {
    await requireCall(tx, discoveryId, callId);
    const latest = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" } });
    if ((latest?.version ?? 0) !== data.expectedVersion) throw conflict("A newer transcript was saved. Reload before adding a revision.");
    const source = data.sourceTranscriptionId ? await tx.contactCallTranscription.findFirst({ where: { id: data.sourceTranscriptionId, callId, status: "SUCCEEDED", acceptedTranscriptId: null, baseVersion: data.expectedVersion } }) : null;
    if (data.sourceTranscriptionId && !source) throw conflict("This Groq draft is unavailable, already reviewed, or based on an older transcript. Reload before reviewing.");
    const transcript = await tx.contactCallTranscript.create({ data: { callId, text: data.text, language: data.language, version: data.expectedVersion + 1, createdById: actor.id, method: source ? "GROQ_WHISPER_REVIEWED" : "MANUAL_AI" }, select: { id: true, version: true } });
    if (source) await tx.contactCallTranscription.update({ where: { id: source.id }, data: { acceptedTranscriptId: transcript.id } });
    await tx.contactCallExtractionRequest.updateMany({ where: { transcript: { callId }, status: "PROCESSING" }, data: { status: "FAILED", errorCode: "TRANSCRIPT_CHANGED", finishedAt: new Date() } });
    await audit(tx, actor, "CONTACT_CALL_TRANSCRIPT_SAVED", callId, { discoveryId, transcriptId: transcript.id, version: transcript.version });
    return transcript;
  });
}
export async function saveExtraction(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, input: unknown) {
  const data = parse(extractionInputSchema, input);
  return mutation(client, actor, discoveryId, ["CONTACT_CREATE"], async (tx) => {
    await requireCall(tx, discoveryId, callId);
    const latest = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" } });
    if (!latest || latest.id !== data.transcriptId) throw conflict("Import extraction results for the latest saved transcript.");
    validateExtractionEvidence(data.result, latest.text);
    const extraction = await tx.contactCallExtraction.create({ data: { transcriptId: latest.id, result: data.result, createdById: actor.id }, select: { id: true } });
    await audit(tx, actor, "CONTACT_CALL_EXTRACTION_IMPORTED", callId, { discoveryId, extractionId: extraction.id, transcriptId: latest.id, factCount: data.result.facts.length });
    return extraction;
  });
}

export async function applyCallExtraction(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, input: unknown) {
  const data = parse(applyInputSchema, input);
  return mutation(client, actor, discoveryId, ["CONTACT_CREATE", "DISCOVERY_EDIT"], async (tx) => {
    await requireCall(tx, discoveryId, callId);
    const extraction = await tx.contactCallExtraction.findFirst({ where: { id: data.extractionId, transcript: { callId } }, include: { changeSet: true } });
    if (!extraction) throw invalid("Extraction was not found for this call.");
    // An exact retry is safe and cannot apply changes a second time.
    if (extraction.changeSet) {
      const prior = parse(applyInputSchema.shape.decisions, extraction.changeSet.decisions);
      const sameDecisions = prior.length === data.decisions.length && prior.every((p) => data.decisions.some((d) => d.field === p.field && d.action === p.action && d.targetSlot === p.targetSlot));
      if (extraction.changeSet.appliedById !== actor.id || extraction.changeSet.revertedAt || !sameDecisions) throw conflict("This extraction has already been reviewed. Import a new result to review again.");
      return tx.contactCallChangeSet.findUniqueOrThrow({ where: { id: extraction.changeSet.id }, select: changeSetSelect });
    }
    const latest = await tx.contactCallTranscript.findFirst({ where: { callId }, orderBy: { version: "desc" } });
    if (latest?.id !== extraction.transcriptId) throw conflict("The transcript has changed. Extract from its latest revision.");
    const newestExtraction = await tx.contactCallExtraction.findFirst({ where: { transcriptId: latest.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (newestExtraction?.id !== extraction.id) throw conflict("A newer extraction is available. Reload to review it.");
    const discovery = await activeCallDiscovery(tx, discoveryId);
    if (discovery.updatedAt.toISOString() !== new Date(data.expectedDiscoveryVersion).toISOString()) throw conflict("Discovery information changed after you opened this review. Reload and confirm against the latest values.");
    const result = parse(extractionSchema, extraction.result);
    let changes: CallChange[];
    try { changes = planCallChanges(discovery, result.facts, data.decisions, result.contacts); } catch (error) { throw invalid(error instanceof Error ? error.message : "Invalid decisions."); }
    const update: Prisma.DiscoveryUncheckedUpdateInput = {};
    const contacts = readPhoneContacts(discovery.phoneContacts, discovery.phone);
    for (const change of changes) {
      if (change.field.includes(".")) {
        const [slot, part] = change.field.split(".") as [PhoneContactSlot, PhoneContactPart];
        setPhoneContactValue(contacts, slot, part, change.after);
        update.phoneContacts = contacts;
      } else update[change.field as "name" | "propertyName" | "ownerContactName" | "address" | "details"] = change.after;
    }
    const updated = changes.length ? await tx.discovery.update({ where: { id: discoveryId }, data: { ...update, updatedById: actor.id }, select: { updatedAt: true } }) : discovery;
    const now = new Date();
    const changeSet = await tx.contactCallChangeSet.create({ data: {
      extractionId: extraction.id, decisions: data.decisions, changes,
      beforePhoneContacts: discovery.phoneContacts ?? Prisma.DbNull,
      afterDiscoveryVersion: updated.updatedAt, appliedById: actor.id, appliedAt: now,
      undoUntil: new Date(now.getTime() + 10_000), recoveryUntil: new Date(now.getTime() + 30 * 86_400_000),
    }, select: changeSetSelect });
    await audit(tx, actor, changes.length ? "CONTACT_CALL_CHANGES_APPLIED" : "CONTACT_CALL_REVIEWED", callId, { discoveryId, extractionId: extraction.id, changeSetId: changeSet.id, fields: changes.map((c) => c.field) });
    return changeSet;
  });
}

export async function undoCallChanges(client: PrismaClient, actor: AuthUser, discoveryId: string, callId: string, changeSetId: string, now = new Date()) {
  return mutation(client, actor, discoveryId, ["CONTACT_CREATE", "DISCOVERY_EDIT"], async (tx, current) => {
    await requireCall(tx, discoveryId, callId);
    const changeSet = await tx.contactCallChangeSet.findFirst({ where: { id: changeSetId, extraction: { transcript: { callId } } } });
    if (!changeSet) throw invalid("Change set was not found for this call.");
    if (changeSet.revertedAt) throw conflict("This change set was already reverted.");
    const canRecover = current.permissions.includes("DELETED_ITEMS_RESTORE");
    if (now > changeSet.recoveryUntil || (!(actor.id === changeSet.appliedById && now <= changeSet.undoUntil) && !canRecover)) throw new AuthError("RECOVERY_WINDOW_EXPIRED", "Immediate Undo is available to the reviewer for 10 seconds. An authorized recovery administrator can revert within 30 days.", 403);
    const changes = changeSet.changes as CallChange[];
    if (!changes.length) throw invalid("This review did not change any Discovery fields.");
    const discovery = await activeCallDiscovery(tx, discoveryId);
    if (discovery.updatedAt.getTime() !== changeSet.afterDiscoveryVersion.getTime() || changes.some((change) => callFieldValue(discovery, change.field) !== change.after)) throw conflict("Discovery information changed after this batch. Revert was stopped to preserve newer work; review the recorded old and new values manually.");
    const update: Prisma.DiscoveryUncheckedUpdateInput = { updatedById: actor.id };
    for (const change of changes) {
      if (change.field.includes(".")) update.phoneContacts = changeSet.beforePhoneContacts ?? Prisma.DbNull;
      else update[change.field as "name" | "propertyName" | "ownerContactName" | "address" | "details"] = change.before;
    }
    await tx.discovery.update({ where: { id: discoveryId }, data: update, select: { id: true } });
    const reverted = await tx.contactCallChangeSet.update({ where: { id: changeSet.id }, data: { revertedAt: now, revertedById: actor.id }, select: changeSetSelect });
    await audit(tx, actor, "CONTACT_CALL_CHANGES_REVERTED", callId, { discoveryId, changeSetId, fields: changes.map((c) => c.field) });
    return reverted;
  });
}

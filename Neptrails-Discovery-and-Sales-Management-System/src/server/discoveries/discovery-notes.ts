import { Prisma, type PrismaClient } from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import {
  acquireDiscoveryLifecycleLock,
  acquireRecoverableEntityLock,
} from "@/server/deletion/lifecycle-lock";

const MAX_NOTE_TYPE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 50_000;

const noteSelect = Prisma.validator<Prisma.DiscoveryNoteSelect>()({
  id: true,
  noteType: true,
  content: true,
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoveryNote = Prisma.DiscoveryNoteGetPayload<{
  select: typeof noteSelect;
}>;

export type CreateDiscoveryNoteInput = {
  noteType?: string | null;
  content: string;
};

export type UpdateDiscoveryNoteInput = Partial<CreateDiscoveryNoteInput>;

type NormalizedNoteInput = {
  noteType?: string | null;
  content?: string;
};

export async function listDiscoveryNotes(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedDiscoveryNote[]> {
  authorize(actor, "DISCOVERY_INTERNAL_NOTE_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  return client.discoveryNote.findMany({
    where: { discoveryId, deletedAt: null },
    select: noteSelect,
    orderBy: [
      { updatedAt: "desc" },
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });
}

export async function createDiscoveryNote(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateDiscoveryNoteInput,
): Promise<ManagedDiscoveryNote> {
  authorize(actor, "DISCOVERY_INTERNAL_NOTE_CREATE");
  const data = normalizeNoteInput(input);

  return client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "DISCOVERY_INTERNAL_NOTE_CREATE",
    );
    await requireActiveDiscovery(transaction, discoveryId);
    const note = await transaction.discoveryNote.create({
      data: {
        discoveryId,
        noteType: data.noteType,
        content: data.content!,
        createdById: actor.id,
        updatedById: actor.id,
      },
      select: noteSelect,
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_NOTE_CREATED",
        entityType: "DiscoveryNote",
        entityId: note.id,
        entityLabel: note.noteType || "Internal Note",
        newValue: toNoteAuditValue(note),
        metadata: {
          source: "discovery-note-management",
          discoveryId,
          noteId: note.id,
          noteType: note.noteType,
          contentChanged: true,
        },
      },
      select: { id: true },
    });
    return note;
  });
}

export async function updateDiscoveryNote(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  noteId: string,
  input: UpdateDiscoveryNoteInput,
): Promise<ManagedDiscoveryNote> {
  authorize(actor, "DISCOVERY_INTERNAL_NOTE_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Internal Note changes were supplied.");
  }
  const data = normalizeNoteInput(input, true);

  return client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await acquireRecoverableEntityLock(transaction, "DiscoveryNote", noteId);
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "DISCOVERY_INTERNAL_NOTE_EDIT",
    );
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await transaction.discoveryNote.findFirst({
      where: { id: noteId, discoveryId, deletedAt: null },
      select: noteSelect,
    });
    if (!existing) throw noteNotFoundError();
    const note = await transaction.discoveryNote.update({
      where: { id: existing.id },
      data: { ...data, updatedById: actor.id },
      select: noteSelect,
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_NOTE_UPDATED",
        entityType: "DiscoveryNote",
        entityId: note.id,
        entityLabel: note.noteType || "Internal Note",
        oldValue: toNoteAuditValue(existing),
        newValue: toNoteAuditValue(note),
        metadata: {
          source: "discovery-note-management",
          discoveryId,
          noteId: note.id,
          noteType: note.noteType,
          contentChanged:
            Object.prototype.hasOwnProperty.call(input, "content") &&
            existing.content !== note.content,
          changedFields: Object.keys(input).sort(),
        },
      },
      select: { id: true },
    });
    return note;
  });
}

function normalizeNoteInput(
  input: UpdateDiscoveryNoteInput,
  partial = false,
): NormalizedNoteInput {
  const output: NormalizedNoteInput = {};
  if (!partial || hasOwn(input, "noteType")) {
    output.noteType = normalizeOptionalText(
      input.noteType,
      MAX_NOTE_TYPE_LENGTH,
      "Note Type",
    );
  }
  if (!partial || hasOwn(input, "content")) {
    output.content = normalizeRequiredText(
      input.content,
      MAX_CONTENT_LENGTH,
      "Content",
    );
  }
  return output;
}

function toNoteAuditValue(note: ManagedDiscoveryNote) {
  return {
    noteType: note.noteType,
    hasContent: Boolean(note.content),
    contentLength: note.content.length,
  };
}

async function requireActiveDiscovery(
  client: Pick<PrismaClient, "discovery">,
  discoveryId: string,
) {
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: { id: true },
  });
  if (!discovery) {
    throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  }
}

function normalizeRequiredText(
  value: string | undefined,
  maximum: number,
  label: string,
) {
  const normalized = value?.trim() ?? "";
  if (!normalized || normalized.length > maximum) {
    throw validationError(
      `${label} is required and must be ${maximum} characters or fewer.`,
    );
  }
  return normalized;
}

function normalizeOptionalText(
  value: string | null | undefined,
  maximum: number,
  label: string,
) {
  const normalized = value?.trim() ?? "";
  if (normalized.length > maximum) {
    throw validationError(`${label} must be ${maximum} characters or fewer.`);
  }
  return normalized || null;
}

function authorize(actor: AuthUser, permission: string) {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
) {
  const record = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });
  if (!record?.isActive) {
    throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  }
  authorize(toAuthUser(record), permission);
}

function hasOwn(value: object, key: PropertyKey) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validationError(message: string) {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function noteNotFoundError() {
  return new AuthError(
    "DISCOVERY_NOTE_NOT_FOUND",
    "Internal Note was not found for this Discovery.",
    404,
  );
}

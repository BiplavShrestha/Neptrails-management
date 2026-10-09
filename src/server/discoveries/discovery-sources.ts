import { Prisma, type PrismaClient } from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";

const MAX_SOURCE_TYPE_LENGTH = 200;
const MAX_SOURCE_URL_LENGTH = 2_048;
const MAX_EXTERNAL_REFERENCE_LENGTH = 500;
const MAX_NOTES_LENGTH = 20_000;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const sourceSelect = Prisma.validator<Prisma.DiscoverySourceSelect>()({
  id: true,
  discoveryId: true,
  sourceType: true,
  sourceUrl: true,
  externalReference: true,
  collectedAt: true,
  notes: true,
  createdBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoverySource = Prisma.DiscoverySourceGetPayload<{
  select: typeof sourceSelect;
}>;

export type CreateDiscoverySourceInput = {
  sourceType: string;
  sourceUrl?: string | null;
  externalReference?: string | null;
  collectedAt?: string | null;
  notes?: string | null;
};

export type UpdateDiscoverySourceInput = Partial<CreateDiscoverySourceInput>;

type NormalizedSourceInput = {
  sourceType?: string;
  sourceUrl?: string | null;
  externalReference?: string | null;
  collectedAt?: Date | null;
  notes?: string | null;
};

export async function listDiscoverySources(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedDiscoverySource[]> {
  authorize(actor, "SOURCE_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  return client.discoverySource.findMany({
    where: { discoveryId },
    select: sourceSelect,
    orderBy: [
      { collectedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });
}

export async function createDiscoverySource(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateDiscoverySourceInput,
): Promise<ManagedDiscoverySource> {
  authorize(actor, "SOURCE_CREATE");
  const data = normalizeSourceInput(input);

  return runSerializableTransaction(client, async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "SOURCE_CREATE");
    await requireActiveDiscovery(transaction, discoveryId);
    const source = await transaction.discoverySource.create({
      data: {
        discoveryId,
        ...data,
        sourceType: data.sourceType!,
        createdById: actor.id,
      },
      select: sourceSelect,
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_SOURCE_CREATED",
        entityType: "DiscoverySource",
        entityId: source.id,
        entityLabel: source.sourceType,
        newValue: toSourceAuditValue(source),
        metadata: {
          source: "discovery-source-management",
          discoveryId,
        },
      },
      select: { id: true },
    });
    return source;
  });
}

export async function updateDiscoverySource(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  sourceId: string,
  input: UpdateDiscoverySourceInput,
): Promise<ManagedDiscoverySource> {
  authorize(actor, "SOURCE_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Discovery Source changes were supplied.");
  }
  const data = normalizeSourceInput(input, true);

  return runSerializableTransaction(client, async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "SOURCE_EDIT");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await transaction.discoverySource.findFirst({
      where: { id: sourceId, discoveryId },
      select: sourceSelect,
    });
    if (!existing) throw sourceNotFoundError();

    const updated = await transaction.discoverySource.update({
      where: { id: existing.id },
      data,
      select: sourceSelect,
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_SOURCE_UPDATED",
        entityType: "DiscoverySource",
        entityId: updated.id,
        entityLabel: updated.sourceType,
        oldValue: toSourceAuditValue(existing),
        newValue: toSourceAuditValue(updated),
        metadata: {
          source: "discovery-source-management",
          discoveryId,
          changedFields: Object.keys(input).sort(),
        },
      },
      select: { id: true },
    });
    return updated;
  });
}

function normalizeSourceInput(
  input: UpdateDiscoverySourceInput,
  partial = false,
): NormalizedSourceInput {
  const output: NormalizedSourceInput = {};
  if (!partial || hasOwn(input, "sourceType")) {
    const sourceType = input.sourceType?.trim() ?? "";
    if (!sourceType || sourceType.length > MAX_SOURCE_TYPE_LENGTH) {
      throw validationError(
        `Source Type is required and must be ${MAX_SOURCE_TYPE_LENGTH} characters or fewer.`,
      );
    }
    output.sourceType = sourceType;
  }
  if (!partial || hasOwn(input, "sourceUrl")) {
    output.sourceUrl = normalizeUrl(input.sourceUrl);
  }
  if (!partial || hasOwn(input, "externalReference")) {
    output.externalReference = normalizeOptionalText(
      input.externalReference,
      MAX_EXTERNAL_REFERENCE_LENGTH,
      "External Reference",
    );
  }
  if (!partial || hasOwn(input, "collectedAt")) {
    output.collectedAt = normalizeDate(input.collectedAt);
  }
  if (!partial || hasOwn(input, "notes")) {
    output.notes = normalizeOptionalText(
      input.notes,
      MAX_NOTES_LENGTH,
      "Notes",
    );
  }
  return output;
}

function normalizeUrl(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? "";
  if (!normalized) return null;
  if (normalized.length > MAX_SOURCE_URL_LENGTH) {
    throw validationError(
      `Source URL must be ${MAX_SOURCE_URL_LENGTH} characters or fewer.`,
    );
  }
  try {
    const url = new URL(normalized);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
    return url.toString();
  } catch {
    throw validationError("Source URL must be a valid HTTP or HTTPS URL.");
  }
}

function normalizeDate(value: string | null | undefined): Date | null {
  const normalized = value?.trim() ?? "";
  if (!normalized) return null;
  if (!ISO_DATE_TIME_PATTERN.test(normalized)) {
    throw validationError("Collected At must be a valid ISO date and time.");
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw validationError("Collected At must be a valid ISO date and time.");
  }
  return date;
}

function normalizeOptionalText(
  value: string | null | undefined,
  maximum: number,
  label: string,
): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > maximum) {
    throw validationError(`${label} must be ${maximum} characters or fewer.`);
  }
  return normalized || null;
}

function toSourceAuditValue(source: ManagedDiscoverySource) {
  return {
    sourceType: source.sourceType,
    sourceUrl: source.sourceUrl,
    externalReference: source.externalReference,
    collectedAt: source.collectedAt?.toISOString() ?? null,
    hasNotes: Boolean(source.notes),
  };
}

async function requireActiveDiscovery(
  client: Pick<PrismaClient, "discovery">,
  discoveryId: string,
): Promise<void> {
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: { id: true },
  });
  if (!discovery) {
    throw new AuthError(
      "DISCOVERY_NOT_FOUND",
      "Discovery was not found.",
      404,
    );
  }
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
): Promise<void> {
  const record = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });
  if (!record?.isActive) {
    throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  }
  authorize(toAuthUser(record), permission);
}

async function runSerializableTransaction<T>(
  client: PrismaClient,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= AUTH_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await client.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (isSerializationConflict(error) && attempt < AUTH_TRANSACTION_ATTEMPTS) continue;
      throw error;
    }
  }
  throw new Error("Unreachable transaction retry state.");
}

function isSerializationConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function sourceNotFoundError(): AuthError {
  return new AuthError(
    "DISCOVERY_SOURCE_NOT_FOUND",
    "Discovery Source was not found for this Discovery.",
    404,
  );
}

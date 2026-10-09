import {
  Prisma,
  type PrismaClient,
  type VerificationResult,
} from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";

const MAX_VERIFICATION_TYPE_LENGTH = 200;
const MAX_NOTES_LENGTH = 20_000;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const verificationSelect = Prisma.validator<Prisma.DiscoveryVerificationSelect>()({
  id: true,
  discoveryId: true,
  verificationType: true,
  result: true,
  notes: true,
  verifiedAt: true,
  verifiedBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoveryVerification =
  Prisma.DiscoveryVerificationGetPayload<{ select: typeof verificationSelect }>;

export type CreateDiscoveryVerificationInput = {
  verificationType: string;
  result: VerificationResult;
  notes?: string | null;
  verifiedAt?: string;
};

export type UpdateDiscoveryVerificationInput =
  Partial<CreateDiscoveryVerificationInput>;

type NormalizedVerificationInput = {
  verificationType?: string;
  result?: VerificationResult;
  notes?: string | null;
  verifiedAt?: Date;
};

export async function listDiscoveryVerifications(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedDiscoveryVerification[]> {
  authorize(actor, "VERIFICATION_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  return client.discoveryVerification.findMany({
    where: { discoveryId },
    select: verificationSelect,
    orderBy: [
      { verifiedAt: "desc" },
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });
}

export async function createDiscoveryVerification(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateDiscoveryVerificationInput,
  now = new Date(),
): Promise<ManagedDiscoveryVerification> {
  authorize(actor, "VERIFICATION_CREATE");
  const data = normalizeVerificationInput(input);

  return client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "VERIFICATION_CREATE",
    );
    await requireActiveDiscovery(transaction, discoveryId);
    const verification = await transaction.discoveryVerification.create({
      data: {
        discoveryId,
        verificationType: data.verificationType!,
        result: data.result!,
        notes: data.notes,
        verifiedAt: data.verifiedAt ?? now,
        verifiedById: actor.id,
      },
      select: verificationSelect,
    });
    await createVerificationAudit(
      transaction,
      actor.id,
      "DISCOVERY_VERIFICATION_CREATED",
      verification,
      null,
      Object.keys(input).sort(),
    );
    return verification;
  });
}

export async function updateDiscoveryVerification(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  verificationId: string,
  input: UpdateDiscoveryVerificationInput,
): Promise<ManagedDiscoveryVerification> {
  authorize(actor, "VERIFICATION_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Verification changes were supplied.");
  }
  const data = normalizeVerificationInput(input, true);

  return client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "VERIFICATION_EDIT",
    );
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await transaction.discoveryVerification.findFirst({
      where: { id: verificationId, discoveryId },
      select: verificationSelect,
    });
    if (!existing) throw verificationNotFoundError();
    const verification = await transaction.discoveryVerification.update({
      where: { id: existing.id },
      data,
      select: verificationSelect,
    });
    await createVerificationAudit(
      transaction,
      actor.id,
      "DISCOVERY_VERIFICATION_UPDATED",
      verification,
      existing,
      Object.keys(input).sort(),
    );
    return verification;
  });
}

function normalizeVerificationInput(
  input: UpdateDiscoveryVerificationInput,
  partial = false,
): NormalizedVerificationInput {
  const output: NormalizedVerificationInput = {};
  if (!partial || hasOwn(input, "verificationType")) {
    output.verificationType = normalizeRequiredText(
      input.verificationType,
      MAX_VERIFICATION_TYPE_LENGTH,
      "Verification Type",
    );
  }
  if (!partial || hasOwn(input, "result")) {
    if (!input.result) throw validationError("Verification Result is required.");
    output.result = input.result;
  }
  if (!partial || hasOwn(input, "notes")) {
    output.notes = normalizeOptionalText(input.notes, MAX_NOTES_LENGTH, "Notes");
  }
  if (hasOwn(input, "verifiedAt")) {
    output.verifiedAt = normalizeRequiredDate(input.verifiedAt, "Verified At");
  }
  return output;
}

async function createVerificationAudit(
  transaction: Prisma.TransactionClient,
  actorId: string,
  action: string,
  verification: ManagedDiscoveryVerification,
  previous: ManagedDiscoveryVerification | null,
  changedFields: string[],
) {
  await transaction.auditLog.create({
    data: {
      actorId,
      action,
      entityType: "DiscoveryVerification",
      entityId: verification.id,
      entityLabel: verification.verificationType,
      ...(previous ? { oldValue: toAuditValue(previous) } : {}),
      newValue: toAuditValue(verification),
      metadata: {
        source: "discovery-verification-management",
        discoveryId: verification.discoveryId,
        changedFields,
      },
    },
    select: { id: true },
  });
}

function toAuditValue(verification: ManagedDiscoveryVerification) {
  return {
    verificationType: verification.verificationType,
    result: verification.result,
    verifiedAt: verification.verifiedAt.toISOString(),
    hasNotes: Boolean(verification.notes),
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

function normalizeRequiredDate(value: string | undefined, label: string): Date {
  const normalized = value?.trim() ?? "";
  if (!ISO_DATE_TIME_PATTERN.test(normalized)) {
    throw validationError(`${label} must be a valid ISO date and time.`);
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw validationError(`${label} must be a valid ISO date and time.`);
  }
  return date;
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

function verificationNotFoundError() {
  return new AuthError(
    "VERIFICATION_NOT_FOUND",
    "Discovery Verification was not found.",
    404,
  );
}

import {
  DiscoveryClaimStatus,
  DiscoveryStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";

import {
  transitionDiscoveryStatusInTransaction,
  type TransactionalStatusTransitionResult,
} from "./discovery-status-workflow";

const MAX_OWNER_NAME_LENGTH = 500;
const MAX_PHONE_LENGTH = 100;
const MAX_EMAIL_LENGTH = 320;
const MAX_OWNER_ROLE_LENGTH = 500;
const MAX_NOTES_LENGTH = 20_000;
const MAX_REJECTION_REASON_LENGTH = 10_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const claimSelect = Prisma.validator<Prisma.DiscoveryClaimSelect>()({
  id: true,
  discoveryId: true,
  requestedOwnerName: true,
  requestedOwnerPhone: true,
  requestedOwnerEmail: true,
  requestedOwnerRole: true,
  claimStatus: true,
  requestNotes: true,
  requestedAt: true,
  reviewedById: true,
  reviewedBy: { select: { id: true, name: true } },
  reviewedAt: true,
  reviewNotes: true,
  rejectionReason: true,
  createdById: true,
  createdBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoveryClaim = Prisma.DiscoveryClaimGetPayload<{
  select: typeof claimSelect;
}>;

export type CreateDiscoveryClaimInput = {
  requestedOwnerName: string;
  requestedOwnerPhone?: string | null;
  requestedOwnerEmail?: string | null;
  requestedOwnerRole?: string | null;
  requestNotes?: string | null;
};

export type ApproveDiscoveryClaimInput = {
  reviewNotes?: string | null;
  transitionToOwnershipTaken?: boolean;
};

export type RejectDiscoveryClaimInput = {
  rejectionReason: string;
  reviewNotes?: string | null;
};

export type ApproveDiscoveryClaimResult = {
  claim: ManagedDiscoveryClaim;
  owner: { ownerName: string | null; ownerPhone: string | null };
  statusTransition: TransactionalStatusTransitionResult | null;
};

type NormalizedClaimInput = {
  requestedOwnerName: string;
  requestedOwnerPhone: string | null;
  requestedOwnerEmail: string | null;
  requestedOwnerRole: string | null;
  requestNotes: string | null;
};

export async function listDiscoveryClaims(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedDiscoveryClaim[]> {
  authorize(actor, "CLAIM_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  return client.discoveryClaim.findMany({
    where: { discoveryId },
    select: claimSelect,
    orderBy: [
      { requestedAt: "desc" },
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });
}

export async function createDiscoveryClaim(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateDiscoveryClaimInput,
): Promise<ManagedDiscoveryClaim> {
  authorize(actor, "CLAIM_CREATE");
  const data = normalizeClaimInput(input);

  return runClaimLockedTransaction(client, discoveryId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "CLAIM_CREATE");
    await requireActiveDiscovery(transaction, discoveryId);
    const pending = await transaction.discoveryClaim.findFirst({
      where: {
        discoveryId,
        claimStatus: DiscoveryClaimStatus.PENDING,
      },
      select: { id: true },
    });
    if (pending) {
      throw new AuthError(
        "PENDING_CLAIM_EXISTS",
        "A pending Ownership Claim already exists for this Discovery.",
        409,
      );
    }
    const claim = await transaction.discoveryClaim.create({
      data: {
        discoveryId,
        ...data,
        createdById: actor.id,
      },
      select: claimSelect,
    });
    await createClaimAudit(
      transaction,
      actor.id,
      "DISCOVERY_CLAIM_CREATED",
      claim,
      null,
      { statusTransitionRequested: false },
    );
    return claim;
  });
}

export async function approveDiscoveryClaim(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  claimId: string,
  input: ApproveDiscoveryClaimInput = {},
  now = new Date(),
): Promise<ApproveDiscoveryClaimResult> {
  authorize(actor, "CLAIM_APPROVE");
  const reviewNotes = normalizeOptionalText(
    input.reviewNotes,
    MAX_NOTES_LENGTH,
    "Review Notes",
  );
  const transitionRequested = input.transitionToOwnershipTaken === true;

  return runClaimLockedTransaction(client, discoveryId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "CLAIM_APPROVE");
    const discovery = await requireActiveDiscovery(transaction, discoveryId);
    const existing = await findClaim(transaction, discoveryId, claimId);
    requirePendingClaim(existing);

    let statusTransition: TransactionalStatusTransitionResult | null = null;
    if (transitionRequested) {
      try {
        statusTransition = await transitionDiscoveryStatusInTransaction(
          transaction,
          actor,
          discoveryId,
          {
            targetStatus: DiscoveryStatus.OWNERSHIP_CLAIM,
            reason: reviewNotes,
          },
        );
      } catch (error) {
        if (
          error instanceof AuthError &&
          [
            "STATUS_TRANSITION_NOT_ALLOWED",
            "STATUS_REASON_REQUIRED",
            "STATUS_UNCHANGED",
          ].includes(error.code)
        ) {
          throw new AuthError(
            "CLAIM_STATUS_TRANSITION_NOT_ALLOWED",
            "The Discovery cannot currently move to Ownership Claim through the approved workflow.",
            409,
          );
        }
        throw error;
      }
    }

    const owner = await transaction.discovery.update({
      where: { id: discovery.id },
      data: {
        ownerName: existing.requestedOwnerName,
        ...(existing.requestedOwnerPhone
          ? { ownerPhone: existing.requestedOwnerPhone }
          : {}),
        updatedById: actor.id,
      },
      select: { ownerName: true, ownerPhone: true },
    });
    const claim = await transaction.discoveryClaim.update({
      where: { id: existing.id },
      data: {
        claimStatus: DiscoveryClaimStatus.APPROVED,
        reviewedById: actor.id,
        reviewedAt: now,
        reviewNotes,
        rejectionReason: null,
      },
      select: claimSelect,
    });
    await createClaimAudit(
      transaction,
      actor.id,
      "DISCOVERY_CLAIM_APPROVED",
      claim,
      existing,
      {
        statusTransitionRequested: transitionRequested,
        statusChanged: statusTransition?.changed ?? false,
      },
    );
    return { claim, owner, statusTransition };
  });
}

export async function rejectDiscoveryClaim(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  claimId: string,
  input: RejectDiscoveryClaimInput,
  now = new Date(),
): Promise<ManagedDiscoveryClaim> {
  authorize(actor, "CLAIM_REJECT");
  const rejectionReason = normalizeRequiredText(
    input.rejectionReason,
    MAX_REJECTION_REASON_LENGTH,
    "Rejection Reason",
    "CLAIM_REJECTION_REASON_REQUIRED",
  );
  const reviewNotes = normalizeOptionalText(
    input.reviewNotes,
    MAX_NOTES_LENGTH,
    "Review Notes",
  );

  return runClaimLockedTransaction(client, discoveryId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "CLAIM_REJECT");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await findClaim(transaction, discoveryId, claimId);
    requirePendingClaim(existing);
    const claim = await transaction.discoveryClaim.update({
      where: { id: existing.id },
      data: {
        claimStatus: DiscoveryClaimStatus.REJECTED,
        reviewedById: actor.id,
        reviewedAt: now,
        reviewNotes,
        rejectionReason,
      },
      select: claimSelect,
    });
    await createClaimAudit(
      transaction,
      actor.id,
      "DISCOVERY_CLAIM_REJECTED",
      claim,
      existing,
      { statusTransitionRequested: false },
    );
    return claim;
  });
}

function normalizeClaimInput(input: CreateDiscoveryClaimInput): NormalizedClaimInput {
  const email = normalizeOptionalText(
    input.requestedOwnerEmail,
    MAX_EMAIL_LENGTH,
    "Owner Email",
  );
  if (email && !EMAIL_PATTERN.test(email)) {
    throw validationError("Owner Email must be a valid email address.");
  }
  return {
    requestedOwnerName: normalizeRequiredText(
      input.requestedOwnerName,
      MAX_OWNER_NAME_LENGTH,
      "Owner Name",
    ),
    requestedOwnerPhone: normalizeOptionalText(
      input.requestedOwnerPhone,
      MAX_PHONE_LENGTH,
      "Owner Phone",
    ),
    requestedOwnerEmail: email?.toLocaleLowerCase("en-US") ?? null,
    requestedOwnerRole: normalizeOptionalText(
      input.requestedOwnerRole,
      MAX_OWNER_ROLE_LENGTH,
      "Owner Role",
    ),
    requestNotes: normalizeOptionalText(
      input.requestNotes,
      MAX_NOTES_LENGTH,
      "Request Notes",
    ),
  };
}

async function findClaim(
  transaction: Prisma.TransactionClient,
  discoveryId: string,
  claimId: string,
): Promise<ManagedDiscoveryClaim> {
  const claim = await transaction.discoveryClaim.findFirst({
    where: { id: claimId, discoveryId },
    select: claimSelect,
  });
  if (!claim) {
    throw new AuthError("CLAIM_NOT_FOUND", "Ownership Claim was not found.", 404);
  }
  return claim;
}

function requirePendingClaim(claim: ManagedDiscoveryClaim) {
  if (claim.claimStatus !== DiscoveryClaimStatus.PENDING) {
    throw new AuthError(
      "CLAIM_NOT_PENDING",
      "Only a pending Ownership Claim can be reviewed.",
      409,
    );
  }
}

async function createClaimAudit(
  transaction: Prisma.TransactionClient,
  actorId: string,
  action: string,
  claim: ManagedDiscoveryClaim,
  previous: ManagedDiscoveryClaim | null,
  metadata: Record<string, unknown>,
) {
  await transaction.auditLog.create({
    data: {
      actorId,
      action,
      entityType: "DiscoveryClaim",
      entityId: claim.id,
      entityLabel: claim.requestedOwnerName,
      ...(previous ? { oldValue: toClaimAuditValue(previous) } : {}),
      newValue: toClaimAuditValue(claim),
      metadata: {
        source: "discovery-claim-management",
        discoveryId: claim.discoveryId,
        ...metadata,
      },
    },
    select: { id: true },
  });
}

function toClaimAuditValue(claim: ManagedDiscoveryClaim) {
  return {
    requestedOwnerName: claim.requestedOwnerName,
    requestedOwnerRole: claim.requestedOwnerRole,
    claimStatus: claim.claimStatus,
    requestedAt: claim.requestedAt.toISOString(),
    reviewedAt: claim.reviewedAt?.toISOString() ?? null,
    hasPhone: Boolean(claim.requestedOwnerPhone),
    hasEmail: Boolean(claim.requestedOwnerEmail),
    hasRequestNotes: Boolean(claim.requestNotes),
    hasReviewNotes: Boolean(claim.reviewNotes),
    hasRejectionReason: Boolean(claim.rejectionReason),
  };
}

async function acquireClaimLock(
  transaction: Prisma.TransactionClient,
  discoveryId: string,
) {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`discovery-claim:${discoveryId}`}, 0)
    )
  `;
}

function runClaimLockedTransaction<T>(
  client: PrismaClient,
  discoveryId: string,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
) {
  return client.$transaction(
    async (transaction) => {
      await acquireDiscoveryLifecycleLock(transaction, discoveryId);
      await acquireClaimLock(transaction, discoveryId);
      return callback(transaction);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    },
  );
}

async function requireActiveDiscovery(
  client: Pick<PrismaClient, "discovery">,
  discoveryId: string,
) {
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: {
      id: true,
      ownerName: true,
      ownerPhone: true,
    },
  });
  if (!discovery) {
    throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  }
  return discovery;
}

function normalizeRequiredText(
  value: string | undefined,
  maximum: number,
  label: string,
  emptyCode: "CLAIM_REJECTION_REASON_REQUIRED" | "VALIDATION_ERROR" = "VALIDATION_ERROR",
) {
  const normalized = value?.trim() ?? "";
  if (!normalized) {
    throw new AuthError(emptyCode, `${label} is required.`, 400);
  }
  if (normalized.length > maximum) {
    throw validationError(`${label} must be ${maximum} characters or fewer.`);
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

function validationError(message: string) {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

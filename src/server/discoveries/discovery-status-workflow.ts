import {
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

const MAX_STATUS_REASON_LENGTH = 10_000;
const MAX_AUDIT_REASON_PREVIEW_LENGTH = 500;

export const DISCOVERY_STATUS_TRANSITIONS = {
  DISCOVERED: ["CONTACTED", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"],
  VERIFIED: ["CONTACTED", "DISCOVERED", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"],
  PUBLISHED: ["CONTACTED", "FOLLOW_UP", "INVALID", "DUPLICATE", "REMOVAL_REQUESTED"],
  CONTACTED: ["FOLLOW_UP", "INTERESTED", "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED"],
  FOLLOW_UP: ["CONTACTED", "FOLLOW_UP", "INTERESTED", "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED"],
  INTERESTED: ["FOLLOW_UP", "OWNERSHIP_REQUESTED", "NOT_INTERESTED", "REMOVAL_REQUESTED"],
  OWNERSHIP_REQUESTED: ["OWNERSHIP_TAKEN", "INTERESTED", "FOLLOW_UP", "NOT_INTERESTED", "REMOVAL_REQUESTED"],
  OWNERSHIP_TAKEN: ["ONBOARDING", "FOLLOW_UP", "REMOVAL_REQUESTED"],
  ONBOARDING: ["LISTED", "FOLLOW_UP", "REMOVAL_REQUESTED"],
  LISTED: ["BOOKABLE", "ONBOARDING", "REMOVAL_REQUESTED"],
  BOOKABLE: ["LISTED", "REMOVAL_REQUESTED"],
  NOT_INTERESTED: ["CONTACTED", "FOLLOW_UP", "INTERESTED", "REMOVAL_REQUESTED"],
  UNREACHABLE: ["CONTACTED", "FOLLOW_UP", "REMOVAL_REQUESTED"],
  REMOVAL_REQUESTED: ["REMOVED", "CONTACTED", "INTERESTED", "OWNERSHIP_TAKEN", "ONBOARDING", "LISTED", "BOOKABLE"],
  REMOVED: ["DISCOVERED"],
  INVALID: ["DISCOVERED"],
  DUPLICATE: ["DISCOVERED"],
} as const satisfies Record<DiscoveryStatus, readonly DiscoveryStatus[]>;

const ALWAYS_REASON_TARGETS = new Set<DiscoveryStatus>([
  DiscoveryStatus.NOT_INTERESTED,
  DiscoveryStatus.UNREACHABLE,
  DiscoveryStatus.REMOVAL_REQUESTED,
  DiscoveryStatus.REMOVED,
  DiscoveryStatus.INVALID,
  DiscoveryStatus.DUPLICATE,
]);

const REASON_REQUIRED_PAIRS = new Set<string>([
  pair(DiscoveryStatus.VERIFIED, DiscoveryStatus.DISCOVERED),
  pair(DiscoveryStatus.INTERESTED, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.OWNERSHIP_REQUESTED, DiscoveryStatus.INTERESTED),
  pair(DiscoveryStatus.OWNERSHIP_REQUESTED, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.OWNERSHIP_TAKEN, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.ONBOARDING, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.LISTED, DiscoveryStatus.ONBOARDING),
  pair(DiscoveryStatus.BOOKABLE, DiscoveryStatus.LISTED),
  pair(DiscoveryStatus.NOT_INTERESTED, DiscoveryStatus.CONTACTED),
  pair(DiscoveryStatus.NOT_INTERESTED, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.NOT_INTERESTED, DiscoveryStatus.INTERESTED),
  pair(DiscoveryStatus.UNREACHABLE, DiscoveryStatus.CONTACTED),
  pair(DiscoveryStatus.UNREACHABLE, DiscoveryStatus.FOLLOW_UP),
  pair(DiscoveryStatus.REMOVED, DiscoveryStatus.DISCOVERED),
  pair(DiscoveryStatus.INVALID, DiscoveryStatus.DISCOVERED),
  pair(DiscoveryStatus.DUPLICATE, DiscoveryStatus.DISCOVERED),
]);

const statusHistorySelect = Prisma.validator<Prisma.DiscoveryStatusHistorySelect>()({
  id: true,
  previousStatus: true,
  newStatus: true,
  reason: true,
  changedAt: true,
  changedBy: { select: { id: true, name: true } },
});

export type ManagedStatusHistory = Prisma.DiscoveryStatusHistoryGetPayload<{
  select: typeof statusHistorySelect;
}>;

export type AllowedStatusTransition = {
  status: DiscoveryStatus;
  reasonRequired: boolean;
};

export type DiscoveryStatusOptions = {
  currentStatus: DiscoveryStatus;
  allowedTransitions: AllowedStatusTransition[];
};

export type ChangeDiscoveryStatusInput = {
  targetStatus: DiscoveryStatus;
  reason?: string | null;
};

export type ChangeDiscoveryStatusResult = {
  discoveryId: string;
  status: DiscoveryStatus;
  history: ManagedStatusHistory;
};

export type TransactionalStatusTransitionResult = {
  discoveryId: string;
  status: DiscoveryStatus;
  history: ManagedStatusHistory | null;
  changed: boolean;
};

export function getAllowedStatusTransitions(
  currentStatus: DiscoveryStatus,
): AllowedStatusTransition[] {
  return DISCOVERY_STATUS_TRANSITIONS[currentStatus]
    .filter((status) => status !== currentStatus)
    .map((status) => ({
      status,
      reasonRequired: isStatusReasonRequired(currentStatus, status),
    }));
}

export function isStatusReasonRequired(
  previousStatus: DiscoveryStatus,
  newStatus: DiscoveryStatus,
): boolean {
  return (
    ALWAYS_REASON_TARGETS.has(newStatus) ||
    previousStatus === DiscoveryStatus.REMOVAL_REQUESTED ||
    REASON_REQUIRED_PAIRS.has(pair(previousStatus, newStatus))
  );
}

export async function getDiscoveryStatusOptions(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<DiscoveryStatusOptions> {
  authorize(actor, "DISCOVERY_VIEW");
  const discovery = await loadActiveDiscovery(client, discoveryId);
  return {
    currentStatus: discovery.status,
    allowedTransitions: getAllowedStatusTransitions(discovery.status),
  };
}

export async function listDiscoveryStatusHistory(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedStatusHistory[]> {
  authorize(actor, "DISCOVERY_VIEW");
  await loadActiveDiscovery(client, discoveryId);
  return client.discoveryStatusHistory.findMany({
    where: { discoveryId },
    select: statusHistorySelect,
    orderBy: [{ changedAt: "desc" }, { id: "desc" }],
  });
}

export async function changeDiscoveryStatus(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: ChangeDiscoveryStatusInput,
): Promise<ChangeDiscoveryStatusResult> {
  authorize(actor, "DISCOVERY_STATUS_CHANGE");

  return client.$transaction(
    async (transaction) => {
      const result = await transitionDiscoveryStatusInTransaction(
        transaction,
        actor,
        discoveryId,
        input,
      );
      if (!result.history) {
        throw new Error("A direct status transition must create history.");
      }
      return {
        discoveryId: result.discoveryId,
        status: result.status,
        history: result.history,
      };
    },
    {
      // The per-Discovery advisory lock serializes status changes. A waiter
      // then reads the preceding committed status before validating its target.
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    },
  );
}

export async function transitionDiscoveryStatusInTransaction(
  transaction: Prisma.TransactionClient,
  actor: AuthUser,
  discoveryId: string,
  input: ChangeDiscoveryStatusInput,
  options: { allowUnchanged?: boolean } = {},
): Promise<TransactionalStatusTransitionResult> {
  authorize(actor, "DISCOVERY_STATUS_CHANGE");
  await acquireDiscoveryLifecycleLock(transaction, discoveryId);
  await assertActorStillAuthorized(
    transaction,
    actor.id,
    "DISCOVERY_STATUS_CHANGE",
  );
  const discovery = await loadActiveDiscovery(transaction, discoveryId);
  const previousStatus = discovery.status;
  const newStatus = input.targetStatus;

  if (newStatus === previousStatus) {
    if (options.allowUnchanged) {
      return {
        discoveryId: discovery.id,
        status: previousStatus,
        history: null,
        changed: false,
      };
    }
    const message =
      previousStatus === DiscoveryStatus.FOLLOW_UP
        ? "FOLLOW_UP is unchanged. Record a Contact Log or Follow-Up Task instead."
        : "Discovery status is already set to the requested value.";
    throw new AuthError("STATUS_UNCHANGED", message, 409);
  }
  const allowed: readonly DiscoveryStatus[] =
    DISCOVERY_STATUS_TRANSITIONS[previousStatus];
  if (!allowed.includes(newStatus)) {
    throw new AuthError(
      "STATUS_TRANSITION_NOT_ALLOWED",
      `Transition from ${previousStatus} to ${newStatus} is not allowed.`,
      409,
    );
  }

  const reason = normalizeReason(input.reason);
  if (isStatusReasonRequired(previousStatus, newStatus) && !reason) {
    throw new AuthError(
      "STATUS_REASON_REQUIRED",
      "A reason is required for this status transition.",
      400,
    );
  }

  await transaction.discovery.update({
    where: { id: discovery.id },
    data: { status: newStatus, updatedById: actor.id },
    select: { id: true },
  });
  const history = await transaction.discoveryStatusHistory.create({
    data: {
      discoveryId: discovery.id,
      previousStatus,
      newStatus,
      reason,
      changedById: actor.id,
    },
    select: statusHistorySelect,
  });
  await transaction.auditLog.create({
    data: {
      actorId: actor.id,
      action: "DISCOVERY_STATUS_CHANGED",
      entityType: "Discovery",
      entityId: discovery.id,
      entityLabel:
        discovery.propertyName ||
        discovery.name ||
        discovery.finalpointFid ||
        discovery.id,
      oldValue: { status: previousStatus },
      newValue: { status: newStatus },
      metadata: {
        source: "discovery-status-workflow",
        previousStatus,
        newStatus,
        reasonPresent: Boolean(reason),
        ...(reason
          ? { reasonPreview: reason.slice(0, MAX_AUDIT_REASON_PREVIEW_LENGTH) }
          : {}),
      },
    },
    select: { id: true },
  });

  return {
    discoveryId: discovery.id,
    status: newStatus,
    history,
    changed: true,
  };
}

async function loadActiveDiscovery(
  client: Pick<PrismaClient, "discovery">,
  discoveryId: string,
) {
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: {
      id: true,
      status: true,
      propertyName: true,
      name: true,
      finalpointFid: true,
    },
  });
  if (!discovery) {
    throw new AuthError(
      "DISCOVERY_NOT_FOUND",
      "Discovery was not found.",
      404,
    );
  }
  return discovery;
}

function normalizeReason(value: string | null | undefined): string | null {
  const reason = value?.trim() ?? "";
  if (reason.length > MAX_STATUS_REASON_LENGTH) {
    throw new AuthError(
      "VALIDATION_ERROR",
      `Reason must be ${MAX_STATUS_REASON_LENGTH} characters or fewer.`,
      400,
    );
  }
  return reason || null;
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

function pair(previousStatus: DiscoveryStatus, newStatus: DiscoveryStatus) {
  return `${previousStatus}->${newStatus}`;
}

import { CURRENT_DISCOVERY_STATUSES, isCurrentDiscoveryStatus } from "@/lib/discovery-workflow";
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

export const DISCOVERY_STATUS_TRANSITIONS = Object.fromEntries(
  Object.values(DiscoveryStatus).map((status) => [status, isCurrentDiscoveryStatus(status) ? [...CURRENT_DISCOVERY_STATUSES] : []]),
) as Record<DiscoveryStatus, DiscoveryStatus[]>;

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
  previousTransition: (AllowedStatusTransition & { historyId: string }) | null;
};

export type ChangeDiscoveryStatusInput = {
  targetStatus: DiscoveryStatus;
  reason?: string | null;
  previousHistoryId?: string;
};

export type ChangeDiscoveryStatusResult = {
  discoveryId: string;
  status: DiscoveryStatus;
  history: ManagedStatusHistory | null;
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
    .map((status) => ({
      status,
      reasonRequired: isStatusReasonRequired(currentStatus, status),
    }));
}

export function isStatusReasonRequired(
  previousStatus: DiscoveryStatus,
  newStatus: DiscoveryStatus,
): boolean {
  void previousStatus;
  void newStatus;
  return false;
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
    previousTransition: await getPreviousStatusTransition(client, discovery),
  };
}

async function getPreviousStatusTransition(
  client: Pick<PrismaClient, "discoveryStatusHistory">,
  discovery: { id: string; status: DiscoveryStatus },
): Promise<DiscoveryStatusOptions["previousTransition"]> {
  const latest = await client.discoveryStatusHistory.findFirst({
    where: { discoveryId: discovery.id },
    select: { id: true, previousStatus: true, newStatus: true },
    orderBy: [{ changedAt: "desc" }, { id: "desc" }],
  });
  if (!latest || latest.newStatus !== discovery.status || !latest.previousStatus ||
      latest.previousStatus === discovery.status ||
      !isCurrentDiscoveryStatus(latest.previousStatus)) return null;
  return { status: latest.previousStatus, reasonRequired: false, historyId: latest.id };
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

  // Resolve returns under the same lock as the status write. A client cannot
  // choose an arbitrary historical status or reuse a stale return option.
  if (input.previousHistoryId !== undefined) {
    const previous = await getPreviousStatusTransition(transaction, discovery);
    if (!previous || previous.historyId !== input.previousHistoryId) {
      throw new AuthError("STATUS_HISTORY_CHANGED", "The status history changed or no previous active status is available. Close and reopen Change Status to reload the options.", 409);
    }
    if (previous.status !== newStatus) {
      throw new AuthError("STATUS_TRANSITION_NOT_ALLOWED", "Choose the previous status shown in Change Status.", 409);
    }
  }

  // Legacy/pending/excluded records can only enter the workflow through the
  // administrator review service, never through generic status/contact APIs.
  if (!isCurrentDiscoveryStatus(previousStatus) || !isCurrentDiscoveryStatus(newStatus)) {
    throw new AuthError("STATUS_TRANSITION_NOT_ALLOWED", "This record requires administrator migration review or restoration.", 409);
  }
  void options; // Retained for callers that previously opted into no-op transitions.
  const reason = normalizeReason(input.reason);
  if (newStatus === previousStatus) {
    return { discoveryId: discovery.id, status: previousStatus, history: null, changed: false };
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
        ...(input.previousHistoryId ? { returnFromHistoryId: input.previousHistoryId } : {}),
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

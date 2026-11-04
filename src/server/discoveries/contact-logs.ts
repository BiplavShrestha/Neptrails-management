import {
  Prisma,
  type DiscoveryStatus,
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
import { normalizeContactNumberKey } from "@/lib/contact-outcomes";

import {
  transitionDiscoveryStatusInTransaction,
  type TransactionalStatusTransitionResult,
} from "./discovery-status-workflow";

const MAX_CONTACT_MODE_LENGTH = 200;
const MAX_SHORT_TEXT_LENGTH = 500;
const MAX_DETAILS_LENGTH = 20_000;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const contactSelect = Prisma.validator<Prisma.ContactLogSelect>()({
  id: true,
  discoveryId: true,
  contactedAt: true,
  contactMode: true,
  contactNumber: true,
  attemptState: true,
  outcome: true,
  purpose: true,
  details: true,
  statusHistoryId: true,
  statusHistory: {
    select: {
      id: true,
      previousStatus: true,
      newStatus: true,
      reason: true,
      changedAt: true,
    },
  },
  createdBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
});

export type ManagedContactLog = Prisma.ContactLogGetPayload<{
  select: typeof contactSelect;
}>;

export type ContactStatusTransitionInput = {
  status: DiscoveryStatus;
  reason?: string | null;
};

export type CreateContactLogInput = {
  contactedAt: string;
  contactMode: string;
  contactNumber?: string | null;
  attemptState?: string | null;
  outcome?: string | null;
  purpose?: string | null;
  details?: string | null;
  statusTransition?: ContactStatusTransitionInput;
};

export type UpdateContactLogInput = Partial<
  Omit<CreateContactLogInput, "statusTransition">
>;

export type CreateContactLogResult = {
  contact: ManagedContactLog;
  statusTransition: TransactionalStatusTransitionResult | null;
};

type NormalizedContactInput = {
  contactedAt?: Date;
  contactMode?: string;
  contactNumber?: string | null;
  contactNumberKey?: string | null;
  attemptState?: string | null;
  outcome?: string | null;
  purpose?: string | null;
  details?: string | null;
};

export async function listContactLogs(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedContactLog[]> {
  authorize(actor, "CONTACT_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  return client.contactLog.findMany({
    where: { discoveryId },
    select: contactSelect,
    orderBy: [
      { contactedAt: "desc" },
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });
}

export async function createContactLog(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateContactLogInput,
): Promise<CreateContactLogResult> {
  authorize(actor, "CONTACT_CREATE");
  if (input.statusTransition) {
    authorize(actor, "DISCOVERY_STATUS_CHANGE");
  }
  const data = normalizeContactInput(input);

  return client.$transaction(
    async (transaction) => {
      await acquireDiscoveryLifecycleLock(transaction, discoveryId);
      await assertActorStillAuthorized(transaction, actor.id, "CONTACT_CREATE");
      let statusTransition: TransactionalStatusTransitionResult | null = null;
      if (input.statusTransition) {
        statusTransition = await transitionDiscoveryStatusInTransaction(
          transaction,
          actor,
          discoveryId,
          {
            targetStatus: input.statusTransition.status,
            reason: input.statusTransition.reason,
          },
          { allowUnchanged: true },
        );
      } else {
        await requireActiveDiscovery(transaction, discoveryId);
      }

      const contact = await transaction.contactLog.create({
        data: {
          discoveryId,
          contactedAt: data.contactedAt!,
          contactMode: data.contactMode!,
          contactNumber: data.contactNumber,
          contactNumberKey: data.contactNumberKey,
          attemptState: data.attemptState,
          outcome: data.outcome,
          purpose: data.purpose,
          details: data.details,
          statusHistoryId: statusTransition?.history?.id ?? null,
          createdById: actor.id,
        },
        select: contactSelect,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "CONTACT_LOG_CREATED",
          entityType: "ContactLog",
          entityId: contact.id,
          entityLabel: contact.contactMode,
          newValue: toContactAuditValue(contact),
          metadata: {
            source: "contact-log-management",
            discoveryId,
            statusChanged: statusTransition?.changed ?? false,
          },
        },
        select: { id: true },
      });
      return { contact, statusTransition };
    },
    {
      // Contact-triggered status changes use the status helper's advisory
      // lock and then read the current committed status in this transaction.
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    },
  );
}

export async function updateContactLog(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  contactId: string,
  input: UpdateContactLogInput,
): Promise<ManagedContactLog> {
  authorize(actor, "CONTACT_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Contact Log changes were supplied.");
  }
  const data = normalizeContactInput(input, true);

  return client.$transaction(async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "CONTACT_EDIT");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await transaction.contactLog.findFirst({
      where: { id: contactId, discoveryId },
      select: contactSelect,
    });
    if (!existing) throw contactNotFoundError();
    const updated = await transaction.contactLog.update({
      where: { id: existing.id },
      data,
      select: contactSelect,
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "CONTACT_LOG_UPDATED",
        entityType: "ContactLog",
        entityId: updated.id,
        entityLabel: updated.contactMode,
        oldValue: toContactAuditValue(existing),
        newValue: toContactAuditValue(updated),
        metadata: {
          source: "contact-log-management",
          discoveryId,
          changedFields: Object.keys(input).sort(),
        },
      },
      select: { id: true },
    });
    return updated;
  });
}

function normalizeContactInput(
  input: UpdateContactLogInput,
  partial = false,
): NormalizedContactInput {
  const output: NormalizedContactInput = {};
  if (!partial || hasOwn(input, "contactedAt")) {
    output.contactedAt = normalizeRequiredDate(input.contactedAt, "Contacted At");
  }
  if (!partial || hasOwn(input, "contactMode")) {
    output.contactMode = normalizeRequiredText(
      input.contactMode,
      MAX_CONTACT_MODE_LENGTH,
      "Contact Mode",
    );
  }
  if (!partial || hasOwn(input, "contactNumber")) {
    output.contactNumber = normalizeOptionalText(
      input.contactNumber,
      100,
      "Contact Number",
    );
    output.contactNumberKey = output.contactNumber
      ? normalizeContactNumberKey(output.contactNumber)
      : null;
    if (output.contactNumber && (output.contactNumberKey?.length ?? 0) < 3) {
      throw validationError("Contact Number must contain at least 3 digits.");
    }
  }
  for (const field of ["attemptState", "outcome", "purpose"] as const) {
    if (!partial || hasOwn(input, field)) {
      output[field] = normalizeOptionalText(
        input[field],
        MAX_SHORT_TEXT_LENGTH,
        fieldLabel(field),
      );
    }
  }
  if (!partial || hasOwn(input, "details")) {
    output.details = normalizeOptionalText(
      input.details,
      MAX_DETAILS_LENGTH,
      "Details",
    );
  }
  return output;
}

function normalizeRequiredDate(
  value: string | null | undefined,
  label: string,
): Date {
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
  value: string | null | undefined,
  maximum: number,
  label: string,
): string {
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
): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > maximum) {
    throw validationError(`${label} must be ${maximum} characters or fewer.`);
  }
  return normalized || null;
}

function fieldLabel(field: "attemptState" | "outcome" | "purpose") {
  return field === "attemptState"
    ? "Attempt State"
    : field === "outcome"
      ? "Feedback"
      : "Purpose";
}

function toContactAuditValue(contact: ManagedContactLog) {
  return {
    contactedAt: contact.contactedAt.toISOString(),
    contactMode: contact.contactMode,
    hasContactNumber: Boolean(contact.contactNumber),
    attemptState: contact.attemptState,
    outcome: contact.outcome,
    purpose: contact.purpose,
    hasDetails: Boolean(contact.details),
    statusHistoryId: contact.statusHistoryId,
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
    throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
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

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function contactNotFoundError(): AuthError {
  return new AuthError(
    "CONTACT_LOG_NOT_FOUND",
    "Contact Log was not found for this Discovery.",
    404,
  );
}

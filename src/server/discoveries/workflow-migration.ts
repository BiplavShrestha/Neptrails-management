import { DiscoveryStatus, Prisma, WorkflowMigrationState, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { ACTIVE_DISCOVERY_STATUSES, canReviewWorkflowMigration } from "@/lib/discovery-workflow";
import { assertPasswordChangeState } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";
import { discoverySearchWhere } from "./discovery-search";

export function assertMigrationReviewer(actor: AuthUser) {
  if (!actor.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  assertPasswordChangeState(actor);
  if (!canReviewWorkflowMigration(actor)) throw new AuthError("NOT_AUTHORIZED", "Only Admin and Super Admin can review migration assignments.", 403);
}

export const migrationDecisionSchema = z.object({
  status: z.enum(ACTIVE_DISCOVERY_STATUSES),
  expectedVersion: z.number().int().nonnegative(),
  expectedStatus: z.enum(DiscoveryStatus),
  expectedUpdatedAt: z.iso.datetime(),
  // Explicitly distinguish restoring an excluded record from reviewing one.
  action: z.enum(["assign", "correct", "restore"]),
  reason: z.string().trim().max(10_000).nullable().optional(),
}).strict();

export async function listWorkflowMigrations(client: PrismaClient, actor: AuthUser, input: {
  page: number; search?: string; state: WorkflowMigrationState; originalStatus?: DiscoveryStatus;
}) {
  assertMigrationReviewer(actor);
  const where: Prisma.DiscoveryWorkflowMigrationWhereInput = {
    state: input.state,
    ...(input.originalStatus ? { originalStatus: input.originalStatus } : {}),
    discovery: { deletedAt: null, ...discoverySearchWhere(input.search) },
  };
  const [records, total] = await Promise.all([
    client.discoveryWorkflowMigration.findMany({
      where, orderBy: [{ migratedAt: "asc" }, { discoveryId: "asc" }], skip: (input.page - 1) * 20, take: 20,
      select: {
        discoveryId: true, originalStatus: true, state: true, version: true, migratedAt: true,
        discovery: { select: { id: true, fid: true, propertyName: true, name: true, status: true, updatedAt: true, address: true } },
      },
    }),
    client.discoveryWorkflowMigration.count({ where }),
  ]);
  return { records, total, page: input.page, totalPages: Math.ceil(total / 20) };
}

export async function getWorkflowMigration(client: PrismaClient, actor: AuthUser, discoveryId: string) {
  assertMigrationReviewer(actor);
  const record = await client.discoveryWorkflowMigration.findFirst({
    where: { discoveryId, discovery: { deletedAt: null } },
    include: {
      decisions: { orderBy: { version: "asc" } },
      discovery: { select: {
        id: true, fid: true, propertyName: true, name: true, status: true, updatedAt: true,
        address: true, details: true, ownerName: true, ownerPhone: true,
        statusHistory: { orderBy: [{ changedAt: "desc" }, { id: "desc" }], select: {
          id: true, previousStatus: true, newStatus: true, reason: true, changedAt: true,
          changedBy: { select: { name: true } },
        } },
        // Contact visibility continues to respect the existing permission.
        ...(actor.permissions.includes("CONTACT_VIEW") ? { contactLogs: {
          orderBy: [{ contactedAt: "desc" as const }, { createdAt: "desc" as const }, { id: "desc" as const }],
          select: { id: true, contactedAt: true, contactMode: true, attemptState: true, outcome: true, purpose: true, details: true },
        } } : {}),
      } },
    },
  });
  if (!record) throw new AuthError("DISCOVERY_NOT_FOUND", "Migration record was not found.", 404);
  return record;
}

export async function decideWorkflowMigration(client: PrismaClient, actor: AuthUser, discoveryId: string, value: unknown) {
  assertMigrationReviewer(actor);
  const parsed = migrationDecisionSchema.safeParse(value);
  if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Choose a workflow state and reload the review before saving.", 400);
  const input = parsed.data;
  return client.$transaction(async (tx) => {
    await acquireDiscoveryLifecycleLock(tx, discoveryId);
    const user = await tx.user.findUnique({ where: { id: actor.id }, select: authUserSelect });
    if (!user?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
    const currentActor = toAuthUser(user);
    assertMigrationReviewer(currentActor);
    const record = await tx.discoveryWorkflowMigration.findFirst({
      where: { discoveryId, discovery: { deletedAt: null } }, include: { discovery: true },
    });
    if (!record) throw new AuthError("DISCOVERY_NOT_FOUND", "Migration record was not found.", 404);
    if (record.version !== input.expectedVersion || record.discovery.status !== input.expectedStatus || record.discovery.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      throw new AuthError("STATUS_HISTORY_CHANGED", "This migration decision or current status changed. Reload before saving.", 409);
    }
    const expectedAction = record.state === "PENDING" ? "assign" : record.state === "EXCLUDED" ? "restore" : "correct";
    if (input.action !== expectedAction) throw new AuthError("VALIDATION_ERROR", "Choose the appropriate review, correction or restoration action.", 400);
    const previousStatus = record.discovery.status;
    if (input.action === "correct" && previousStatus === input.status) return { changed: false };
    const version = record.version + 1;
    const reason = input.reason || null;
    const decision = await tx.discoveryWorkflowMigrationDecision.create({ data: {
      discoveryId, version, action: input.action.toUpperCase(), previousStatus, newStatus: input.status,
      reason, reviewerId: currentActor.id, reviewerName: currentActor.name,
    } });
    await tx.discoveryWorkflowMigration.update({ where: { discoveryId }, data: { state: "REVIEWED", version } });
    await tx.discovery.update({ where: { id: discoveryId }, data: { status: input.status, updatedById: currentActor.id } });
    if (previousStatus !== input.status) await tx.discoveryStatusHistory.create({ data: {
      discoveryId, previousStatus, newStatus: input.status, reason, changedById: currentActor.id,
    } });
    await tx.auditLog.create({ data: {
      actorId: currentActor.id, action: `DISCOVERY_MIGRATION_${decision.action}`,
      entityType: "Discovery", entityId: discoveryId,
      entityLabel: record.discovery.propertyName || record.discovery.name || String(record.discovery.fid),
      oldValue: { status: previousStatus, state: record.state, version: record.version },
      newValue: { status: input.status, state: "REVIEWED", version },
      metadata: { originalStatus: record.originalStatus, decisionId: decision.id, reason },
    } });
    return { changed: previousStatus !== input.status, decision };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5_000, timeout: 15_000 });
}

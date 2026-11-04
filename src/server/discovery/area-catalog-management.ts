import { randomUUID } from "node:crypto";

import {
  DiscoveryAreaAssignmentStatus,
  DiscoveryAreaNameSource,
  DiscoveryAreaReviewStatus,
  type OsmObjectType,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { createAreaActionNotifications } from "./area-detection";
import { DISCOVERY_AREA_HIERARCHY_LOCK_ID } from "./security-lock";

export async function reviewDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
  input: { decision: "approve" | "correction_required"; reason?: string | null },
) {
  authorize(actor);
  const reason = normalizeReason(input.reason);
  if (input.decision === "correction_required" && !reason) {
    throw new AuthError("VALIDATION_ERROR", "Provide a correction reason.", 400);
  }
  return client.$transaction(async (transaction) => {
    await acquireAreaLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id);
    const area = await transaction.discoveryArea.findUnique({
      where: { id: areaId },
      select: { id: true, name: true, nameSource: true, reviewStatus: true, archivedAt: true },
    });
    if (!area) throw areaNotFound();
    if (area.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Restore the Area before reviewing it.", 409);
    const reviewStatus = input.decision === "approve"
      ? DiscoveryAreaReviewStatus.APPROVED
      : DiscoveryAreaReviewStatus.CORRECTION_REQUIRED;
    if (area.reviewStatus === reviewStatus) return area;
    await transaction.discoveryArea.update({
      where: { id: areaId },
      data: { reviewStatus, reviewedAt: new Date(), reviewedById: actor.id },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: input.decision === "approve" ? "DISCOVERY_AREA_APPROVED" : "DISCOVERY_AREA_CORRECTION_REQUIRED",
        entityType: "DiscoveryArea",
        entityId: area.id,
        entityLabel: area.name,
        oldValue: { reviewStatus: area.reviewStatus },
        newValue: { reviewStatus, reason },
        metadata: { nameSource: area.nameSource },
      },
      select: { id: true },
    });
    return { ...area, reviewStatus };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function linkDiscoveryAreaOsmIdentity(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
  input: { osmType: OsmObjectType; osmId: string; geographicContext?: string | null; reason: string },
) {
  authorize(actor);
  const osmId = parseOsmId(input.osmId);
  const reason = normalizeReason(input.reason);
  if (!reason) throw new AuthError("VALIDATION_ERROR", "Provide a reason for linking an OSM identity.", 400);
  return client.$transaction(async (transaction) => {
    await acquireAreaLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id);
    const area = await transaction.discoveryArea.findUnique({ where: { id: areaId }, select: { id: true, name: true, osmType: true, osmId: true, archivedAt: true } });
    if (!area) throw areaNotFound();
    if (area.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Restore the Area before linking an OSM identity.", 409);
    const duplicate = await transaction.discoveryArea.findFirst({
      where: { osmType: input.osmType, osmId, id: { not: areaId } },
      select: { id: true, name: true },
    });
    if (duplicate) throw new AuthError("AREA_OSM_IDENTITY_EXISTS", `This OSM identity is already linked to ${duplicate.name}. Merge or review that Area first.`, 409);
    await transaction.discoveryArea.update({
      where: { id: areaId },
      data: {
        osmType: input.osmType,
        osmId,
        ...(input.geographicContext !== undefined ? { geographicContext: normalizeContext(input.geographicContext) } : {}),
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_OSM_IDENTITY_LINKED",
        entityType: "DiscoveryArea",
        entityId: area.id,
        entityLabel: area.name,
        oldValue: { osmType: area.osmType, osmId: area.osmId?.toString() ?? null },
        newValue: { osmType: input.osmType, osmId: osmId.toString(), reason },
        metadata: { geographicContext: input.geographicContext ?? null },
      },
      select: { id: true },
    });
    return { id: area.id, name: area.name, osmType: input.osmType, osmId: osmId.toString() };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function mergeDiscoveryAreas(
  client: PrismaClient,
  actor: AuthUser,
  sourceAreaId: string,
  input: { targetAreaId: string; reason: string },
) {
  authorize(actor);
  const reason = normalizeReason(input.reason);
  if (!reason) throw new AuthError("VALIDATION_ERROR", "Provide a merge reason.", 400);
  if (sourceAreaId === input.targetAreaId) throw new AuthError("VALIDATION_ERROR", "Select a different target Area.", 400);
  return client.$transaction(async (transaction) => {
    await acquireAreaLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id);
    const [source, target] = await Promise.all([
      transaction.discoveryArea.findUnique({ where: { id: sourceAreaId }, select: { id: true, name: true, parentId: true, isActive: true, archivedAt: true, mergedIntoId: true } }),
      transaction.discoveryArea.findUnique({ where: { id: input.targetAreaId }, select: { id: true, name: true, parentId: true, isActive: true, archivedAt: true, mergedIntoId: true } }),
    ]);
    if (!source || !target) throw areaNotFound();
    if (source.archivedAt || source.mergedIntoId) throw new AuthError("DISCOVERY_AREA_INACTIVE", "The source Area is already archived or merged.", 409);
    if (target.archivedAt || target.mergedIntoId || !target.isActive) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Select an active target Area.", 409);

    const [discoveries, children] = await Promise.all([
      transaction.discovery.findMany({ where: { areaId: sourceAreaId }, select: { id: true, areaAssignmentSource: true, areaAssignmentStatus: true }, orderBy: { id: "asc" } }),
      transaction.discoveryArea.findMany({ where: { parentId: sourceAreaId, id: { not: input.targetAreaId } }, select: { id: true }, orderBy: { id: "asc" } }),
    ]);
    const targetDescendsFromSource = await hasAncestor(transaction, input.targetAreaId, sourceAreaId);
    if (targetDescendsFromSource) {
      await transaction.discoveryArea.update({ where: { id: target.id }, data: { parentId: source.parentId }, select: { id: true } });
    }
    if (children.length) {
      await transaction.discoveryArea.updateMany({ where: { id: { in: children.map(({ id }) => id) } }, data: { parentId: target.id } });
    }
    if (discoveries.length) {
      await transaction.discoveryAreaAssignmentHistory.createMany({
        data: discoveries.map((discovery) => ({
          discoveryId: discovery.id,
          previousAreaId: source.id,
          newAreaId: target.id,
          source: discovery.areaAssignmentSource,
          status: discovery.areaAssignmentStatus,
          action: "AREA_MERGE_TRANSFER",
          reason,
          actorId: actor.id,
        })),
      });
      await transaction.discovery.updateMany({ where: { areaId: source.id }, data: { areaId: target.id } });
    }
    await transaction.discoveryArea.update({
      where: { id: source.id },
      data: {
        isActive: false,
        reviewStatus: DiscoveryAreaReviewStatus.ARCHIVED,
        archivedAt: new Date(),
        archivedById: actor.id,
        archiveReason: reason,
        mergedIntoId: target.id,
      },
      select: { id: true },
    });
    const merge = await transaction.discoveryAreaMerge.create({
      data: { id: randomUUID(), sourceAreaId: source.id, targetAreaId: target.id, actorId: actor.id, reason, discoveryCount: discoveries.length, childAreaCount: children.length },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_MERGED",
        entityType: "DiscoveryArea",
        entityId: source.id,
        entityLabel: source.name,
        oldValue: { name: source.name, isActive: source.isActive },
        newValue: { mergedIntoId: target.id, targetName: target.name, discoveryCount: discoveries.length, childAreaCount: children.length, reason },
        metadata: { mergeId: merge.id },
      },
      select: { id: true },
    });
    return { mergeId: merge.id, sourceAreaId, targetAreaId: target.id, discoveryCount: discoveries.length, childAreaCount: children.length };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 30_000 });
}

export async function archiveDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
  reasonValue: string,
) {
  authorize(actor);
  const reason = normalizeReason(reasonValue);
  if (!reason) throw new AuthError("VALIDATION_ERROR", "Provide an archive reason.", 400);
  return client.$transaction(async (transaction) => {
    await acquireAreaLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id);
    const area = await transaction.discoveryArea.findUnique({ where: { id: areaId }, select: { id: true, name: true, archivedAt: true, mergedIntoId: true } });
    if (!area) throw areaNotFound();
    if (area.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "The Area is already archived.", 409);
    const discoveries = await transaction.discovery.findMany({ where: { areaId }, select: { id: true, areaAssignmentSource: true }, orderBy: { id: "asc" } });
    if (discoveries.length) {
      await transaction.discoveryAreaAssignmentHistory.createMany({
        data: discoveries.map((discovery) => ({
          discoveryId: discovery.id,
          previousAreaId: areaId,
          newAreaId: areaId,
          source: discovery.areaAssignmentSource,
          status: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION,
          action: "AREA_ARCHIVED_REASSIGNMENT_NEEDED",
          reason,
          actorId: actor.id,
        })),
      });
      await transaction.discovery.updateMany({ where: { areaId }, data: { areaAssignmentStatus: DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION } });
      for (const discovery of discoveries) {
        await createAreaActionNotifications(transaction, {
          discoveryId: discovery.id,
          type: "AREA_VERIFICATION_NEEDED",
          dedupeKey: `area-archive-verification:${areaId}:${discovery.id}`,
        });
      }
    }
    await transaction.discoveryArea.update({ where: { id: areaId }, data: { isActive: false, archivedAt: new Date(), archivedById: actor.id, archiveReason: reason, reviewStatus: DiscoveryAreaReviewStatus.ARCHIVED }, select: { id: true } });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_ARCHIVED",
        entityType: "DiscoveryArea",
        entityId: areaId,
        entityLabel: area.name,
        oldValue: { archivedAt: null },
        newValue: { archivedAt: new Date(), reason, discoveriesFlagged: discoveries.length },
        metadata: { discoveryCount: discoveries.length },
      },
      select: { id: true },
    });
    return { areaId, discoveriesFlagged: discoveries.length };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 30_000 });
}

export async function restoreDiscoveryArea(client: PrismaClient, actor: AuthUser, areaId: string, reasonValue: string) {
  authorize(actor);
  const reason = normalizeReason(reasonValue);
  if (!reason) throw new AuthError("VALIDATION_ERROR", "Provide a restore reason.", 400);
  return client.$transaction(async (transaction) => {
    await acquireAreaLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id);
    const area = await transaction.discoveryArea.findUnique({ where: { id: areaId }, select: { id: true, name: true, nameSource: true, archivedAt: true, mergedIntoId: true } });
    if (!area) throw areaNotFound();
    if (!area.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "The Area is not archived.", 409);
    if (area.mergedIntoId) throw new AuthError("DISCOVERY_AREA_MERGED", "A merged Area cannot be restored independently. Restore the target Area or request a new review.", 409);
    await transaction.discoveryArea.update({
      where: { id: areaId },
      data: {
        isActive: true,
        archivedAt: null,
        archivedById: null,
        archiveReason: null,
        reviewStatus: area.nameSource === DiscoveryAreaNameSource.MANUAL ? DiscoveryAreaReviewStatus.PENDING_REVIEW : DiscoveryAreaReviewStatus.APPROVED,
        reviewedAt: null,
        reviewedById: null,
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_RESTORED",
        entityType: "DiscoveryArea",
        entityId: area.id,
        entityLabel: area.name,
        oldValue: { archivedAt: area.archivedAt },
        newValue: { archivedAt: null, reviewStatus: area.nameSource === DiscoveryAreaNameSource.MANUAL ? "PENDING_REVIEW" : "APPROVED", reason },
        metadata: { assignmentReferencesPreserved: true },
      },
      select: { id: true },
    });
    return { id: area.id, name: area.name, restored: true };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

async function hasAncestor(transaction: Prisma.TransactionClient, areaId: string, ancestorId: string): Promise<boolean> {
  let currentId: string | null = areaId;
  const visited = new Set<string>();
  while (currentId) {
    if (currentId === ancestorId) return true;
    if (visited.has(currentId)) throw new AuthError("AREA_HIERARCHY_CYCLE", "Area hierarchy contains a cycle.", 409);
    visited.add(currentId);
    const row: { parentId: string | null } | null = await transaction.discoveryArea.findUnique({ where: { id: currentId }, select: { parentId: true } });
    currentId = row?.parentId ?? null;
  }
  return false;
}

async function acquireAreaLock(transaction: Prisma.TransactionClient): Promise<void> {
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${DISCOVERY_AREA_HIERARCHY_LOCK_ID})`;
}

async function assertActorStillAuthorized(transaction: Prisma.TransactionClient, actorId: string): Promise<void> {
  const user = await transaction.user.findUnique({ where: { id: actorId }, select: authUserSelect });
  if (!user?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  authorize(toAuthUser(user));
}

function authorize(actor: AuthUser): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, "AREA_ADMIN");
}

function parseOsmId(value: string): bigint {
  if (!/^[1-9]\d{0,18}$/.test(value)) throw new AuthError("VALIDATION_ERROR", "OSM ID must be a positive integer.", 400);
  return BigInt(value);
}

function normalizeContext(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 500) throw new AuthError("VALIDATION_ERROR", "Geographic context must be 500 characters or fewer.", 400);
  return normalized || null;
}

function normalizeReason(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 2_000) throw new AuthError("VALIDATION_ERROR", "Reason must be 2,000 characters or fewer.", 400);
  return normalized || null;
}

function areaNotFound(): AuthError {
  return new AuthError("DISCOVERY_AREA_NOT_FOUND", "Discovery Area was not found.", 404);
}

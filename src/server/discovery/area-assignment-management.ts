import { randomUUID } from "node:crypto";

import {
  DiscoveryAreaAssignmentSource,
  DiscoveryAreaAssignmentStatus,
  DiscoveryAreaDetectionJobStatus,
  DiscoveryAreaNameSource,
  DiscoveryAreaReviewStatus,
  DiscoveryAreaSuggestionStatus,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";
import { readDiscoveryLocations, type DiscoveryLocation } from "@/server/discoveries/discovery-gis";
import { validateAreaLocation, writeAreaLocation } from "./area-gis";
import { queueAreaDetection } from "./area-detection";
import { coordinateFingerprint } from "./nominatim";

export type AreaDuplicateCandidate = {
  id: string;
  name: string;
  geographicContext: string | null;
  reviewStatus: DiscoveryAreaReviewStatus;
};

export type ManualAreaInput = {
  name: string;
  geographicContext: string;
  areaType?: string | null;
  nameNe?: string | null;
  description?: string | null;
  location?: DiscoveryLocation | null;
  overridePossibleMatchesReason?: string | null;
};

export async function getDiscoveryAreaAssignment(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
) {
  authorize(actor, "DISCOVERY_VIEW");
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: {
      id: true,
      fid: true,
      areaId: true,
      areaAssignmentStatus: true,
      areaAssignmentSource: true,
      locationRevision: true,
      area: { select: { id: true, name: true, nameNe: true, geographicContext: true } },
      areaSuggestions: {
        orderBy: { suggestedAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          coordinateHash: true,
          locationRevision: true,
          suggestedAt: true,
          reviewedAt: true,
          reviewReason: true,
          area: { select: { id: true, name: true, nameNe: true, geographicContext: true, areaType: true } },
        },
      },
      areaAssignmentHistory: {
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          previousArea: { select: { id: true, name: true } },
          newArea: { select: { id: true, name: true } },
          source: true,
          status: true,
          action: true,
          reason: true,
          createdAt: true,
          actor: { select: { id: true, name: true } },
        },
      },
      areaDetectionJobs: {
        where: { status: { in: [DiscoveryAreaDetectionJobStatus.QUEUED, DiscoveryAreaDetectionJobStatus.PROCESSING, DiscoveryAreaDetectionJobStatus.RETRY_WAIT] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, status: true, availableAt: true, attemptCount: true, lastErrorCode: true },
      },
    },
  });
  if (!discovery) throw notFound();
  const coordinates = (await readDiscoveryLocations(client, [discoveryId])).get(discoveryId) ?? null;
  return { ...discovery, location: coordinates };
}

export async function findManualAreaDuplicates(
  client: PrismaClient,
  actor: AuthUser,
  input: Pick<ManualAreaInput, "name" | "geographicContext">,
): Promise<AreaDuplicateCandidate[]> {
  authorize(actor, "DISCOVERY_EDIT");
  const name = normalizeName(input.name);
  const context = normalizeName(input.geographicContext);
  if (!name || !context) return [];
  const possible = await client.discoveryArea.findMany({
    where: {
      archivedAt: null,
      reviewStatus: { not: DiscoveryAreaReviewStatus.ARCHIVED },
      name: { contains: input.name.trim().slice(0, 200), mode: "insensitive" },
    },
    select: { id: true, name: true, geographicContext: true, reviewStatus: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 50,
  });
  return possible.filter(({ name: candidateName, geographicContext }) =>
    normalizeName(candidateName) === name && normalizeName(geographicContext ?? "") === context,
  ).slice(0, 10);
}

export async function assignManualArea(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: { areaId: string | null; reason?: string | null },
) {
  authorize(actor, "DISCOVERY_EDIT");
  const reason = normalizeReason(input.reason);
  return client.$transaction(async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_EDIT");
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    const current = await loadAssignmentState(transaction, discoveryId);
    const nextAreaId = input.areaId;
    if (nextAreaId) await assertAssignableArea(transaction, nextAreaId);

    if (current.areaId === nextAreaId && current.areaAssignmentSource === (nextAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null) &&
      current.areaAssignmentStatus === (nextAreaId ? DiscoveryAreaAssignmentStatus.VERIFIED : current.areaAssignmentStatus)) {
      return getDiscoveryAreaAssignment(transaction as unknown as PrismaClient, actor, discoveryId);
    }

    const location = (await readDiscoveryLocations(transaction, [discoveryId])).get(discoveryId) ?? null;
    const status = nextAreaId
      ? DiscoveryAreaAssignmentStatus.VERIFIED
      : location ? DiscoveryAreaAssignmentStatus.DETECTING : DiscoveryAreaAssignmentStatus.UNASSIGNED;
    const locationRevision = current.locationRevision + (!nextAreaId && location ? 1 : 0);
    await transaction.discovery.update({
      where: { id: discoveryId },
      data: {
        areaId: nextAreaId,
        areaAssignmentSource: nextAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null,
        areaAssignmentStatus: status,
        ...(locationRevision !== current.locationRevision ? { locationRevision } : {}),
      },
      select: { id: true },
    });
    await transaction.discoveryAreaSuggestion.updateMany({
      where: { discoveryId, status: DiscoveryAreaSuggestionStatus.PENDING },
      data: { status: DiscoveryAreaSuggestionStatus.SUPERSEDED, reviewedAt: new Date(), reviewReason: "A manual Area assignment replaced this suggestion." },
    });
    await transaction.discoveryAreaAssignmentHistory.create({
      data: {
        discoveryId,
        previousAreaId: current.areaId,
        newAreaId: nextAreaId,
        source: nextAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null,
        status,
        action: nextAreaId ? "MANUAL_AREA_ASSIGNED" : "MANUAL_AREA_CLEARED",
        reason,
        actorId: actor.id,
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: nextAreaId ? "DISCOVERY_AREA_MANUALLY_ASSIGNED" : "DISCOVERY_AREA_MANUALLY_CLEARED",
        entityType: "Discovery",
        entityId: discoveryId,
        entityLabel: `Discovery ${current.fid}`,
        oldValue: { areaId: current.areaId, source: current.areaAssignmentSource, status: current.areaAssignmentStatus },
        newValue: { areaId: nextAreaId, source: nextAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null, status },
        metadata: { reason },
      },
      select: { id: true },
    });
    if (!nextAreaId && location) {
      await queueAreaDetection(transaction, { discoveryId, coordinates: location, locationRevision, requestedById: actor.id, ignoreRejectedSuggestion: true });
    }
    return getDiscoveryAreaAssignment(transaction as unknown as PrismaClient, actor, discoveryId);
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function createAndAssignManualArea(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: ManualAreaInput,
) {
  authorize(actor, "DISCOVERY_EDIT");
  const name = validateName(input.name);
  const geographicContext = validateText(input.geographicContext, 300, "Geographic context", true)!;
  const nameNe = validateText(input.nameNe, 200, "Nepali name", false);
  const areaType = validateText(input.areaType, 100, "Area type", false);
  const description = validateText(input.description, 10_000, "Description", false);
  const reason = normalizeReason(input.overridePossibleMatchesReason);
  const location = input.location == null ? null : validateAreaLocation(input.location);

  return client.$transaction(async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_EDIT");
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    const current = await loadAssignmentState(transaction, discoveryId);
    const candidates = await findDuplicateMatchesInTransaction(transaction, name, geographicContext);
    if (candidates.length && !reason) return { created: false as const, duplicateCandidates: candidates };

    const slug = await uniqueSlug(transaction, name);
    const areaId = randomUUID();
    await transaction.discoveryArea.create({
      data: {
        id: areaId,
        name,
        nameNe,
        slug,
        areaType,
        description,
        geographicContext,
        nameSource: DiscoveryAreaNameSource.MANUAL,
        reviewStatus: DiscoveryAreaReviewStatus.PENDING_REVIEW,
        createdById: actor.id,
        isActive: true,
      },
      select: { id: true },
    });
    if (location) await writeAreaLocation(transaction, areaId, location);

    const discoveryLocation = (await readDiscoveryLocations(transaction, [discoveryId])).get(discoveryId) ?? null;
    const nextRevision = current.locationRevision;
    await transaction.discovery.update({
      where: { id: discoveryId },
      data: {
        areaId,
        areaAssignmentSource: DiscoveryAreaAssignmentSource.MANUAL,
        areaAssignmentStatus: DiscoveryAreaAssignmentStatus.VERIFIED,
      },
      select: { id: true },
    });
    await transaction.discoveryAreaAssignmentHistory.create({
      data: {
        discoveryId,
        previousAreaId: current.areaId,
        newAreaId: areaId,
        source: DiscoveryAreaAssignmentSource.MANUAL,
        status: DiscoveryAreaAssignmentStatus.VERIFIED,
        action: "MANUAL_AREA_CREATED_AND_ASSIGNED",
        reason,
        actorId: actor.id,
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_MANUALLY_CREATED",
        entityType: "DiscoveryArea",
        entityId: areaId,
        entityLabel: name,
        newValue: { name, nameNe, slug, geographicContext, areaType, reviewStatus: DiscoveryAreaReviewStatus.PENDING_REVIEW },
        metadata: { discoveryId, overridePossibleMatchesReason: reason, duplicateCandidateIds: candidates.map(({ id }) => id) },
      },
      select: { id: true },
    });
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_AREA_MANUALLY_ASSIGNED",
        entityType: "Discovery",
        entityId: discoveryId,
        entityLabel: `Discovery ${current.fid}`,
        oldValue: { areaId: current.areaId, status: current.areaAssignmentStatus },
        newValue: { areaId, source: DiscoveryAreaAssignmentSource.MANUAL, status: DiscoveryAreaAssignmentStatus.VERIFIED },
        metadata: { areaCreated: true, reason },
      },
      select: { id: true },
    });
    const pending = await transaction.discoveryAreaSuggestion.findMany({
      where: { discoveryId, status: DiscoveryAreaSuggestionStatus.PENDING },
      select: { id: true },
    });
    if (pending.length) {
      await transaction.discoveryAreaSuggestion.updateMany({
        where: { id: { in: pending.map(({ id }) => id) } },
        data: { status: DiscoveryAreaSuggestionStatus.SUPERSEDED, reviewedAt: new Date(), reviewReason: "A manual Area assignment replaced this suggestion." },
      });
    }
    if (discoveryLocation) {
      // Keep the current coordinates revision: this job is a suggestion request
      // against the same point and must not invalidate the manual assignment.
      await queueAreaDetection(transaction, { discoveryId, coordinates: discoveryLocation, locationRevision: nextRevision, requestedById: actor.id });
    }
    return { created: true as const, areaId, assignment: await getDiscoveryAreaAssignment(transaction as unknown as PrismaClient, actor, discoveryId) };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function retryAreaDetection(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  options: { forceRefresh?: boolean } = {},
) {
  authorize(actor, "DISCOVERY_EDIT");
  if (options.forceRefresh) authorize(actor, "AREA_ADMIN");
  return client.$transaction(async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, options.forceRefresh ? "AREA_ADMIN" : "DISCOVERY_EDIT");
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    const current = await loadAssignmentState(transaction, discoveryId);
    const coordinates = (await readDiscoveryLocations(transaction, [discoveryId])).get(discoveryId) ?? null;
    if (!coordinates) throw new AuthError("INVALID_COORDINATES", "Add valid coordinates before retrying Area detection.", 409);
    const result = await queueAreaDetection(transaction, {
      discoveryId,
      coordinates,
      locationRevision: current.locationRevision,
      requestedById: actor.id,
      forceRefresh: options.forceRefresh,
      ignoreRejectedSuggestion: true,
    });
    if (result.created) {
      const status = current.areaAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL && current.areaId
        ? DiscoveryAreaAssignmentStatus.VERIFIED
        : current.areaId
          ? DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION
          : DiscoveryAreaAssignmentStatus.DETECTING;
      await transaction.discovery.update({ where: { id: discoveryId }, data: { areaAssignmentStatus: status }, select: { id: true } });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_AREA_DETECTION_RETRY_REQUESTED",
          entityType: "Discovery",
          entityId: discoveryId,
          entityLabel: `Discovery ${current.fid}`,
          newValue: { jobId: result.jobId, forceRefresh: options.forceRefresh ?? false },
          metadata: { coordinateHash: result.coordinateHash },
        },
        select: { id: true },
      });
    }
    return { ...result, assignment: await getDiscoveryAreaAssignment(transaction as unknown as PrismaClient, actor, discoveryId) };
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

export async function reviewAreaSuggestion(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  suggestionId: string,
  input: { action: "approve" | "reject"; reason?: string | null },
) {
  authorize(actor, "DISCOVERY_EDIT");
  const reason = normalizeReason(input.reason);
  if (input.action === "reject" && !reason) throw new AuthError("VALIDATION_ERROR", "Provide a reason when rejecting an Area suggestion.", 400);
  return client.$transaction(async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_EDIT");
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    const current = await loadAssignmentState(transaction, discoveryId);
    const suggestion = await transaction.discoveryAreaSuggestion.findFirst({
      where: { id: suggestionId, discoveryId },
      select: { id: true, areaId: true, coordinateHash: true, locationRevision: true, status: true, area: { select: { id: true, isActive: true, archivedAt: true, reviewStatus: true } } },
    });
    if (!suggestion) throw new AuthError("AREA_SUGGESTION_NOT_FOUND", "Area suggestion was not found.", 404);
    if (suggestion.status !== DiscoveryAreaSuggestionStatus.PENDING) throw new AuthError("AREA_SUGGESTION_NOT_PENDING", "This Area suggestion has already been reviewed.", 409);
    const coordinates = (await readDiscoveryLocations(transaction, [discoveryId])).get(discoveryId) ?? null;
    if (!coordinates || coordinateFingerprint(coordinates) !== suggestion.coordinateHash || current.deletedAt || current.locationRevision !== suggestion.locationRevision) {
      throw new AuthError("AREA_SUGGESTION_STALE", "Coordinates changed; this suggestion is no longer current.", 409);
    }

    if (input.action === "approve") {
      if (!suggestion.area.isActive || suggestion.area.archivedAt || suggestion.area.reviewStatus === DiscoveryAreaReviewStatus.ARCHIVED) throw new AuthError("DISCOVERY_AREA_INACTIVE", "The suggested Area is no longer available.", 409);
      await transaction.discoveryAreaSuggestion.update({ where: { id: suggestion.id }, data: { status: DiscoveryAreaSuggestionStatus.APPROVED, reviewedAt: new Date(), reviewedById: actor.id, reviewReason: reason }, select: { id: true } });
      await transaction.discovery.update({ where: { id: discoveryId }, data: { areaId: suggestion.areaId, areaAssignmentSource: DiscoveryAreaAssignmentSource.OSM, areaAssignmentStatus: DiscoveryAreaAssignmentStatus.VERIFIED }, select: { id: true } });
      await transaction.discoveryAreaAssignmentHistory.create({ data: { discoveryId, previousAreaId: current.areaId, newAreaId: suggestion.areaId, source: DiscoveryAreaAssignmentSource.OSM, status: DiscoveryAreaAssignmentStatus.VERIFIED, action: "OSM_AREA_SUGGESTION_APPROVED", reason, actorId: actor.id }, select: { id: true } });
    } else {
      await transaction.discoveryAreaSuggestion.update({ where: { id: suggestion.id }, data: { status: DiscoveryAreaSuggestionStatus.REJECTED, reviewedAt: new Date(), reviewedById: actor.id, reviewReason: reason }, select: { id: true } });
      const verifiedAreaId = current.areaId;
      const source = verifiedAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null;
      const status = verifiedAreaId ? DiscoveryAreaAssignmentStatus.VERIFIED : DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION;
      await transaction.discovery.update({ where: { id: discoveryId }, data: { areaAssignmentSource: source, areaAssignmentStatus: status }, select: { id: true } });
      await transaction.discoveryAreaAssignmentHistory.create({ data: { discoveryId, previousAreaId: current.areaId, newAreaId: current.areaId, source, status, action: "OSM_AREA_SUGGESTION_REJECTED", reason, actorId: actor.id }, select: { id: true } });
    }
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: input.action === "approve" ? "DISCOVERY_AREA_SUGGESTION_APPROVED" : "DISCOVERY_AREA_SUGGESTION_REJECTED",
        entityType: "DiscoveryAreaSuggestion",
        entityId: suggestion.id,
        entityLabel: `Discovery ${current.fid}`,
        oldValue: { areaId: current.areaId, status: suggestion.status },
        newValue: { suggestedAreaId: suggestion.areaId, status: input.action === "approve" ? "APPROVED" : "REJECTED", reason },
        metadata: { discoveryId },
      },
      select: { id: true },
    });
    return getDiscoveryAreaAssignment(transaction as unknown as PrismaClient, actor, discoveryId);
  }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 15_000 });
}

async function loadAssignmentState(transaction: Prisma.TransactionClient, discoveryId: string) {
  const current = await transaction.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: { id: true, fid: true, areaId: true, areaAssignmentSource: true, areaAssignmentStatus: true, locationRevision: true, deletedAt: true },
  });
  if (!current) throw notFound();
  return current;
}

async function assertAssignableArea(transaction: Prisma.TransactionClient, areaId: string): Promise<void> {
  const area = await transaction.discoveryArea.findUnique({ where: { id: areaId }, select: { id: true, isActive: true, archivedAt: true, reviewStatus: true } });
  if (!area) throw new AuthError("DISCOVERY_AREA_NOT_FOUND", "Discovery Area was not found.", 404);
  if (!area.isActive || area.archivedAt || area.reviewStatus === DiscoveryAreaReviewStatus.ARCHIVED) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Select an active, non-archived Area.", 409);
}

async function assertActorStillAuthorized(transaction: Prisma.TransactionClient, actorId: string, permission: string): Promise<void> {
  const record = await transaction.user.findUnique({ where: { id: actorId }, select: authUserSelect });
  if (!record?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  const current = toAuthUser(record);
  authorize(current, permission);
}

async function findDuplicateMatchesInTransaction(
  transaction: Prisma.TransactionClient,
  name: string,
  context: string,
): Promise<AreaDuplicateCandidate[]> {
  const possible = await transaction.discoveryArea.findMany({
    where: { archivedAt: null, reviewStatus: { not: DiscoveryAreaReviewStatus.ARCHIVED }, name: { contains: name, mode: "insensitive" } },
    select: { id: true, name: true, geographicContext: true, reviewStatus: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 50,
  });
  const normalizedName = normalizeName(name);
  const normalizedContext = normalizeName(context);
  return possible.filter((candidate) => normalizeName(candidate.name) === normalizedName && normalizeName(candidate.geographicContext ?? "") === normalizedContext).slice(0, 10);
}

async function uniqueSlug(transaction: Prisma.TransactionClient, name: string): Promise<string> {
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("en-US").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 180) || "area";
  let candidate = base;
  for (let suffix = 2; await transaction.discoveryArea.findUnique({ where: { slug: candidate }, select: { id: true } }); suffix += 1) candidate = `${base}-${suffix}`;
  return candidate;
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

function validateName(value: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 200) throw new AuthError("VALIDATION_ERROR", "Area name is required and must be 200 characters or fewer.", 400);
  return normalized;
}

function validateText(value: string | null | undefined, max: number, label: string, required: boolean): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > max || (required && !normalized)) throw new AuthError("VALIDATION_ERROR", `${label} is required and must be ${max} characters or fewer.`, 400);
  return normalized || null;
}

function normalizeReason(value: string | null | undefined): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 2_000) throw new AuthError("VALIDATION_ERROR", "Reason must be 2,000 characters or fewer.", 400);
  return normalized || null;
}

function normalizeName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en").replace(/\s+/g, " ");
}

function notFound(): AuthError {
  return new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
}

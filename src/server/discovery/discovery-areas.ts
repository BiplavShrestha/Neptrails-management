import { Prisma, type PrismaClient } from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

import {
  readAreaGisValues,
  validateAreaLocation,
  writeAreaLocation,
  type AreaGisValue,
  type AreaLocation,
  type GeoJsonMultiPolygon,
} from "./area-gis";
import { DISCOVERY_AREA_HIERARCHY_LOCK_ID } from "./security-lock";

const MAX_AREA_LIST_PAGE = 100_000;
const DEFAULT_PAGE_SIZE = 20;

export type AreaParentSummary = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
};

export type ManagedDiscoveryArea = {
  id: string;
  name: string;
  nameNe: string | null;
  slug: string;
  areaType: string | null;
  description: string | null;
  geographicContext: string | null;
  nameSource: string;
  reviewStatus: string;
  reviewedAt: Date | null;
  osmType: string | null;
  osmId: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
  mergedIntoId: string | null;
  parentId: string | null;
  parent: AreaParentSummary | null;
  location: AreaLocation | null;
  hasBoundary: boolean;
  boundary?: GeoJsonMultiPolygon | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type DiscoveryAreaTreeNode = ManagedDiscoveryArea & {
  children: DiscoveryAreaTreeNode[];
  hierarchyIssue?: true;
};

export type DiscoveryAreaListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  areaType?: string;
  isActive?: boolean;
  archived?: boolean;
  reviewStatus?: "PENDING_REVIEW" | "APPROVED" | "CORRECTION_REQUIRED" | "ARCHIVED";
  parentId?: string | null;
  sortBy?:
    | "name"
    | "slug"
    | "areaType"
    | "createdAt"
    | "updatedAt"
    | "isActive";
  sortOrder?: "asc" | "desc";
};

export type DiscoveryAreaListResult = {
  areas: ManagedDiscoveryArea[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type CreateDiscoveryAreaInput = {
  name: string;
  slug: string;
  areaType?: string | null;
  description?: string | null;
  parentId?: string | null;
  location?: AreaLocation | null;
};

export type UpdateDiscoveryAreaInput = {
  name?: string;
  slug?: string;
  areaType?: string | null;
  description?: string | null;
  parentId?: string | null;
  location?: AreaLocation | null;
};

const areaSelect = Prisma.validator<Prisma.DiscoveryAreaSelect>()({
  id: true,
  name: true,
  nameNe: true,
  slug: true,
  areaType: true,
  description: true,
  geographicContext: true,
  nameSource: true,
  reviewStatus: true,
  reviewedAt: true,
  osmType: true,
  osmId: true,
  archivedAt: true,
  archiveReason: true,
  mergedIntoId: true,
  parentId: true,
  parent: {
    select: {
      id: true,
      name: true,
      slug: true,
      isActive: true,
    },
  },
  isActive: true,
  createdAt: true,
  updatedAt: true,
});

type AreaRecord = Prisma.DiscoveryAreaGetPayload<{
  select: typeof areaSelect;
}>;

type HierarchyRecord = {
  id: string;
  parentId: string | null;
  isActive: boolean;
};

export async function listDiscoveryAreas(
  client: PrismaClient,
  actor: AuthUser,
  input: DiscoveryAreaListInput = {},
): Promise<DiscoveryAreaListResult> {
  authorize(actor, "AREA_VIEW");

  const page = Math.min(
    normalizePositiveInteger(input.page, 1),
    MAX_AREA_LIST_PAGE,
  );
  const pageSize = Math.min(
    normalizePositiveInteger(input.pageSize, DEFAULT_PAGE_SIZE),
    100,
  );
  const search = input.search?.trim().slice(0, 200);
  const areaType = input.areaType?.trim().slice(0, 100);
  const where: Prisma.DiscoveryAreaWhereInput = {
    ...(input.archived === undefined ? {} : { archivedAt: input.archived ? { not: null } : null }),
    ...(input.reviewStatus ? { reviewStatus: input.reviewStatus } : {}),
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
    ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
    ...(areaType
      ? { areaType: { equals: areaType, mode: "insensitive" } }
      : {}),
    ...(search
      ? { name: { contains: search, mode: "insensitive" } }
      : {}),
  };

  const [records, total] = await Promise.all([
    client.discoveryArea.findMany({
      where,
      select: areaSelect,
      orderBy: [
        getAreaOrderBy(input.sortBy ?? "name", input.sortOrder ?? "asc"),
        { id: "asc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.discoveryArea.count({ where }),
  ]);
  const gisValues = await readAreaGisValues(
    client,
    records.map(({ id }) => id),
  );

  return {
    areas: records.map((record) =>
      toManagedArea(record, gisValues.get(record.id)),
    ),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function getDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
): Promise<ManagedDiscoveryArea> {
  authorize(actor, "AREA_VIEW");

  const record = await client.discoveryArea.findUnique({
    where: { id: areaId },
    select: areaSelect,
  });
  if (!record) throw areaNotFoundError();

  const gisValues = await readAreaGisValues(client, [record.id], {
    includeBoundary: true,
  });
  return toManagedArea(record, gisValues.get(record.id));
}

export async function getDiscoveryAreaTree(
  client: PrismaClient,
  actor: AuthUser,
): Promise<DiscoveryAreaTreeNode[]> {
  authorize(actor, "AREA_VIEW");

  const records = await client.discoveryArea.findMany({
    select: areaSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const gisValues = await readAreaGisValues(
    client,
    records.map(({ id }) => id),
  );
  return buildDiscoveryAreaTree(
    records.map((record) => toManagedArea(record, gisValues.get(record.id))),
  );
}

export async function createDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  input: CreateDiscoveryAreaInput,
): Promise<ManagedDiscoveryArea> {
  authorize(actor, "AREA_CREATE");

  const name = validateName(input.name);
  const slug = normalizeSlug(input.slug);
  const areaType = normalizeOptionalText(input.areaType, 100, "Area type");
  const description = normalizeOptionalText(
    input.description,
    10_000,
    "Description",
  );
  const parentId = input.parentId ?? null;
  const hasLocation = input.location !== undefined;
  const location =
    input.location === null || input.location === undefined
      ? input.location
      : validateAreaLocation(input.location);

  try {
    return await runAreaTransaction(client, async (transaction) => {
      await acquireHierarchyLock(transaction);
      await assertActorStillAuthorized(transaction, actor.id, "AREA_CREATE");
      if (parentId) {
        const hierarchy = await loadHierarchy(transaction);
        requireEligibleParent(hierarchy, parentId);
        // A new Area cannot make an existing malformed cyclic component grow.
        assertCycleFreeParentChange(hierarchy, "", parentId);
      }

      const created = await transaction.discoveryArea.create({
        data: {
          name,
          slug,
          areaType,
          description,
          parentId,
          createdById: actor.id,
          nameSource: "MANUAL",
          reviewStatus: "PENDING_REVIEW",
          isActive: true,
        },
        select: areaSelect,
      });

      if (hasLocation) {
        await writeAreaLocation(transaction, created.id, location ?? null);
      }

      const area = await loadManagedArea(transaction, created.id, true);
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_AREA_CREATED",
          entityType: "DiscoveryArea",
          entityId: area.id,
          entityLabel: area.name,
          newValue: toAreaAuditValue(area),
          metadata: { source: "discovery-area-management" },
        },
        select: { id: true },
      });

      return area;
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraintError(error)) throw areaSlugExistsError();
    throw error;
  }
}

export async function updateDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
  input: UpdateDiscoveryAreaInput,
): Promise<ManagedDiscoveryArea> {
  authorize(actor, "AREA_EDIT");

  const hasParent = Object.prototype.hasOwnProperty.call(input, "parentId");
  const hasLocation = Object.prototype.hasOwnProperty.call(input, "location");
  const data: Prisma.DiscoveryAreaUpdateInput = {};
  if (input.name !== undefined) data.name = validateName(input.name);
  if (input.slug !== undefined) data.slug = normalizeSlug(input.slug);
  if (input.areaType !== undefined) {
    data.areaType = normalizeOptionalText(input.areaType, 100, "Area type");
  }
  if (input.description !== undefined) {
    data.description = normalizeOptionalText(
      input.description,
      10_000,
      "Description",
    );
  }
  const location =
    input.location === null || input.location === undefined
      ? input.location
      : validateAreaLocation(input.location);

  if (Object.keys(data).length === 0 && !hasParent && !hasLocation) {
    throw validationError("No Area changes supplied.");
  }

  try {
    return await runAreaTransaction(client, async (transaction) => {
      await acquireHierarchyLock(transaction);
      await assertActorStillAuthorized(transaction, actor.id, "AREA_EDIT");
      const target = await loadManagedArea(transaction, areaId, true);
      if (target.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Restore the Area before editing it.", 409);
      const hierarchy = await loadHierarchy(transaction);

      if (hasParent) {
        const parentId = input.parentId ?? null;
        if (parentId !== target.parentId) {
          if (parentId) {
            requireEligibleParent(hierarchy, parentId);
            assertCycleFreeParentChange(hierarchy, areaId, parentId);
          }
          data.parent = parentId
            ? { connect: { id: parentId } }
            : { disconnect: true };
        }
      }

      await transaction.discoveryArea.update({
        where: { id: target.id },
        data,
        select: { id: true },
      });
      if (hasLocation) {
        await writeAreaLocation(transaction, target.id, location ?? null);
      }

      const updated = await loadManagedArea(transaction, target.id, true);
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_AREA_UPDATED",
          entityType: "DiscoveryArea",
          entityId: target.id,
          entityLabel: updated.name,
          oldValue: toAreaAuditValue(target),
          newValue: toAreaAuditValue(updated),
          metadata: { source: "discovery-area-management" },
        },
        select: { id: true },
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraintError(error)) throw areaSlugExistsError();
    throw error;
  }
}

export async function disableDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
): Promise<ManagedDiscoveryArea> {
  return setDiscoveryAreaActive(client, actor, areaId, false);
}

export async function enableDiscoveryArea(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
): Promise<ManagedDiscoveryArea> {
  return setDiscoveryAreaActive(client, actor, areaId, true);
}

export function buildDiscoveryAreaTree(
  areas: readonly ManagedDiscoveryArea[],
): DiscoveryAreaTreeNode[] {
  const sorted = [...areas].sort(compareAreas);
  const byId = new Map(sorted.map((area) => [area.id, area]));
  const childIds = new Map<string, string[]>();

  for (const area of sorted) {
    if (!area.parentId) continue;
    const children = childIds.get(area.parentId) ?? [];
    children.push(area.id);
    childIds.set(area.parentId, children);
  }
  for (const children of childIds.values()) {
    children.sort((leftId, rightId) =>
      compareAreas(byId.get(leftId)!, byId.get(rightId)!),
    );
  }

  const emitted = new Set<string>();
  const buildNode = (
    areaId: string,
    ancestors: ReadonlySet<string>,
    forcedIssue = false,
  ): DiscoveryAreaTreeNode | null => {
    const area = byId.get(areaId);
    if (!area || emitted.has(areaId)) return null;

    emitted.add(areaId);
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(areaId);
    let hierarchyIssue =
      forcedIssue || Boolean(area.parentId && !byId.has(area.parentId));
    const children: DiscoveryAreaTreeNode[] = [];

    for (const childId of childIds.get(areaId) ?? []) {
      if (nextAncestors.has(childId) || emitted.has(childId)) {
        hierarchyIssue = true;
        continue;
      }
      const child = buildNode(childId, nextAncestors);
      if (child) children.push(child);
    }

    return {
      ...area,
      children,
      ...(hierarchyIssue ? { hierarchyIssue: true as const } : {}),
    };
  };

  const roots: DiscoveryAreaTreeNode[] = [];
  for (const area of sorted) {
    if (!area.parentId || !byId.has(area.parentId)) {
      const node = buildNode(area.id, new Set());
      if (node) roots.push(node);
    }
  }

  // Cyclic components have no root. Emit each remaining component once and
  // mark it so malformed legacy data is visible without recursive looping.
  for (const area of sorted) {
    if (!emitted.has(area.id)) {
      const node = buildNode(area.id, new Set(), true);
      if (node) roots.push(node);
    }
  }

  return roots;
}

export function normalizeAreaSlug(value: string): string {
  return normalizeSlug(value);
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

async function setDiscoveryAreaActive(
  client: PrismaClient,
  actor: AuthUser,
  areaId: string,
  isActive: boolean,
): Promise<ManagedDiscoveryArea> {
  authorize(actor, "AREA_DISABLE");

  return runAreaTransaction(client, async (transaction) => {
    await acquireHierarchyLock(transaction);
    await assertActorStillAuthorized(transaction, actor.id, "AREA_DISABLE");
    const target = await loadManagedArea(transaction, areaId, true);
    if (isActive && target.archivedAt) throw new AuthError("DISCOVERY_AREA_INACTIVE", "Restore the Area through the Area review workflow.", 409);
    if (target.isActive === isActive) return target;

    await transaction.discoveryArea.update({
      where: { id: target.id },
      data: { isActive },
      select: { id: true },
    });
    const updated = await loadManagedArea(transaction, target.id, true);
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: isActive
          ? "DISCOVERY_AREA_ENABLED"
          : "DISCOVERY_AREA_DISABLED",
        entityType: "DiscoveryArea",
        entityId: target.id,
        entityLabel: target.name,
        oldValue: { isActive: target.isActive },
        newValue: { isActive },
        metadata: { source: "discovery-area-management" },
      },
      select: { id: true },
    });

    return updated;
  });
}

async function acquireHierarchyLock(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(${DISCOVERY_AREA_HIERARCHY_LOCK_ID})
  `;
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
): Promise<void> {
  const actorRecord = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });
  if (!actorRecord?.isActive) {
    throw new AuthError(
      "NOT_AUTHENTICATED",
      "Authentication is required.",
      401,
    );
  }

  const currentActor = toAuthUser(actorRecord);
  authorize(currentActor, permission);
}

async function loadHierarchy(
  transaction: Prisma.TransactionClient,
): Promise<HierarchyRecord[]> {
  return transaction.discoveryArea.findMany({
    select: { id: true, parentId: true, isActive: true },
  });
}

function requireEligibleParent(
  hierarchy: readonly HierarchyRecord[],
  parentId: string,
): void {
  const parent = hierarchy.find(({ id }) => id === parentId);
  if (!parent) {
    throw new AuthError(
      "AREA_PARENT_NOT_FOUND",
      "The selected parent Area was not found.",
      400,
    );
  }
  if (!parent.isActive) {
    throw new AuthError(
      "AREA_PARENT_INACTIVE",
      "The selected parent Area is inactive.",
      409,
    );
  }
}

function assertCycleFreeParentChange(
  hierarchy: readonly HierarchyRecord[],
  areaId: string,
  parentId: string,
): void {
  if (areaId === parentId) throw hierarchyCycleError();

  const parentById = new Map(
    hierarchy.map((area) => [area.id, area.parentId] as const),
  );
  const visited = new Set<string>();
  let currentId: string | null | undefined = parentId;
  while (currentId) {
    if (currentId === areaId || visited.has(currentId)) {
      throw hierarchyCycleError();
    }
    visited.add(currentId);
    currentId = parentById.get(currentId);
  }
}

async function loadManagedArea(
  transaction: Prisma.TransactionClient,
  areaId: string,
  includeBoundary: boolean,
): Promise<ManagedDiscoveryArea> {
  const record = await transaction.discoveryArea.findUnique({
    where: { id: areaId },
    select: areaSelect,
  });
  if (!record) throw areaNotFoundError();
  const gisValues = await readAreaGisValues(transaction, [areaId], {
    includeBoundary,
  });
  return toManagedArea(record, gisValues.get(areaId));
}

function toManagedArea(
  record: AreaRecord,
  gisValue: AreaGisValue | undefined,
): ManagedDiscoveryArea {
  return {
    ...record,
    osmId: record.osmId?.toString() ?? null,
    location: gisValue?.location ?? null,
    hasBoundary: gisValue?.hasBoundary ?? false,
    ...(gisValue && "boundary" in gisValue
      ? { boundary: gisValue.boundary ?? null }
      : {}),
  };
}

function toAreaAuditValue(area: ManagedDiscoveryArea) {
  return {
    name: area.name,
    nameNe: area.nameNe,
    geographicContext: area.geographicContext,
    nameSource: area.nameSource,
    reviewStatus: area.reviewStatus,
    osmType: area.osmType,
    osmId: area.osmId,
    archivedAt: area.archivedAt,
    slug: area.slug,
    areaType: area.areaType,
    description: area.description,
    parentId: area.parentId,
    location: area.location,
    isActive: area.isActive,
  };
}

function validateName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 200) {
    throw validationError(
      "Name is required and must be 200 characters or fewer.",
    );
  }
  return name;
}

function normalizeSlug(value: string): string {
  const slug = value
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-US")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  if (!slug || slug.length > 200) {
    throw validationError(
      "Slug must contain letters or numbers and be 200 characters or fewer.",
    );
  }
  return slug;
}

function normalizeOptionalText(
  value: string | null | undefined,
  maximumLength: number,
  label: string,
): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > maximumLength) {
    throw validationError(
      `${label} must be ${maximumLength} characters or fewer.`,
    );
  }
  return normalized || null;
}

function getAreaOrderBy(
  sortBy: NonNullable<DiscoveryAreaListInput["sortBy"]>,
  sortOrder: NonNullable<DiscoveryAreaListInput["sortOrder"]>,
): Prisma.DiscoveryAreaOrderByWithRelationInput {
  switch (sortBy) {
    case "slug":
      return { slug: sortOrder };
    case "areaType":
      return { areaType: sortOrder };
    case "createdAt":
      return { createdAt: sortOrder };
    case "updatedAt":
      return { updatedAt: sortOrder };
    case "isActive":
      return { isActive: sortOrder };
    case "name":
    default:
      return { name: sortOrder };
  }
}

function compareAreas(
  left: Pick<ManagedDiscoveryArea, "id" | "name">,
  right: Pick<ManagedDiscoveryArea, "id" | "name">,
): number {
  return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

async function runAreaTransaction<T>(
  client: PrismaClient,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (
    let attempt = 1;
    attempt <= AUTH_TRANSACTION_ATTEMPTS;
    attempt += 1
  ) {
    try {
      return await client.$transaction(callback, {
        // The advisory lock is the serialization mechanism for this graph.
        // READ COMMITTED ensures a transaction that waited for the lock reads
        // the preceding writer's committed hierarchy and active state.
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (isSerializationConflict(error) && attempt < AUTH_TRANSACTION_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Unreachable transaction retry state.");
}

function isSerializationConflict(error: unknown): boolean {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034") ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2034")
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002") ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002")
  );
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function areaNotFoundError(): AuthError {
  return new AuthError("AREA_NOT_FOUND", "Area was not found.", 404);
}

function areaSlugExistsError(): AuthError {
  return new AuthError(
    "AREA_SLUG_EXISTS",
    "An Area with that slug already exists.",
    409,
  );
}

function hierarchyCycleError(): AuthError {
  return new AuthError(
    "AREA_HIERARCHY_CYCLE",
    "The selected parent would create an Area hierarchy cycle.",
    409,
  );
}

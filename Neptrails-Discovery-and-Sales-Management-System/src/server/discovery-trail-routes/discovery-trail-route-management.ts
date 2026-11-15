import { Prisma, type PrismaClient } from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

const MAX_TYPE_LIST_PAGE = 100_000;
const MAX_NAME_LENGTH = 120;
const MAX_SLUG_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 10_000;

const discoveryTrailRouteSelect = Prisma.validator<Prisma.DiscoveryTrailRouteSelect>()({
  id: true,
  name: true,
  slug: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoveryTrailRoute = Prisma.DiscoveryTrailRouteGetPayload<{
  select: typeof discoveryTrailRouteSelect;
}>;

export type DiscoveryTrailRouteListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  isActive?: boolean;
  sortBy?: "name" | "slug" | "isActive" | "createdAt" | "updatedAt";
  sortOrder?: "asc" | "desc";
};

export type DiscoveryTrailRouteListResult = {
  routes: ManagedDiscoveryTrailRoute[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type CreateDiscoveryTrailRouteInput = {
  name: string;
  slug: string;
  description?: string | null;
};

export type UpdateDiscoveryTrailRouteInput = {
  name?: string;
  slug?: string;
  description?: string | null;
};

export async function listDiscoveryTrailRoutes(
  client: PrismaClient,
  actor: AuthUser,
  input: DiscoveryTrailRouteListInput = {},
): Promise<DiscoveryTrailRouteListResult> {
  authorize(actor, "AREA_VIEW");

  const page = Math.min(
    normalizePositiveInteger(input.page, 1),
    MAX_TYPE_LIST_PAGE,
  );
  const pageSize = Math.min(normalizePositiveInteger(input.pageSize, 20), 100);
  const search = input.search?.trim().slice(0, MAX_NAME_LENGTH);
  const where: Prisma.DiscoveryTrailRouteWhereInput = {
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
    ...(search
      ? { name: { contains: search, mode: "insensitive" } }
      : {}),
  };
  const orderBy = getDiscoveryTrailRouteOrderBy(
    input.sortBy ?? "name",
    input.sortOrder ?? "asc",
  );

  const [records, total] = await Promise.all([
    client.discoveryTrailRoute.findMany({
      where,
      select: discoveryTrailRouteSelect,
      orderBy: [orderBy, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.discoveryTrailRoute.count({ where }),
  ]);

  return {
    routes: records,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function getDiscoveryTrailRoute(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryTrailRoute> {
  authorize(actor, "AREA_VIEW");

  const type = await client.discoveryTrailRoute.findUnique({
    where: { id: typeId },
    select: discoveryTrailRouteSelect,
  });

  if (!type) throw typeNotFoundError();
  return type;
}

export async function createDiscoveryTrailRoute(
  client: PrismaClient,
  actor: AuthUser,
  input: CreateDiscoveryTrailRouteInput,
): Promise<ManagedDiscoveryTrailRoute> {
  authorize(actor, "AREA_CREATE");

  const name = normalizeName(input.name);
  const slug = normalizeDiscoveryTrailRouteSlug(input.slug);
  const description = normalizeDescription(input.description);

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await assertActorStillAuthorized(transaction, actor.id, "AREA_CREATE");
      await assertSlugAvailable(transaction, slug);

      const type = await transaction.discoveryTrailRoute.create({
        data: {
          name,
          nameKey: name.toLowerCase(),
          slug,
          description,
          isActive: true,
        },
        select: discoveryTrailRouteSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_TRAIL_ROUTE_CREATED",
          entityType: "DiscoveryTrailRoute",
          entityId: type.id,
          entityLabel: type.name,
          newValue: toAuditValue(type),
          metadata: { source: "discovery-trail-route-management" },
        },
        select: { id: true },
      });

      return type;
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraintError(error)) throw typeSlugExistsError();
    throw error;
  }
}

export async function updateDiscoveryTrailRoute(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
  input: UpdateDiscoveryTrailRouteInput,
): Promise<ManagedDiscoveryTrailRoute> {
  authorize(actor, "AREA_EDIT");

  const data: {
    name?: string;
    nameKey?: string;
    slug?: string;
    description?: string | null;
  } = {};
  if (input.name !== undefined) { data.name = normalizeName(input.name); data.nameKey = data.name.toLowerCase(); }
  if (input.slug !== undefined) {
    data.slug = normalizeDiscoveryTrailRouteSlug(input.slug);
  }
  if (input.description !== undefined) {
    data.description = normalizeDescription(input.description);
  }
  if (Object.keys(data).length === 0) {
    throw validationError("No Trail Route changes were supplied.");
  }

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await assertActorStillAuthorized(transaction, actor.id, "AREA_EDIT");
      const existing = await findDiscoveryTrailRoute(transaction, typeId);

      if (data.slug && data.slug !== existing.slug) {
        await assertSlugAvailable(transaction, data.slug, existing.id);
      }

      const updated = await transaction.discoveryTrailRoute.update({
        where: { id: existing.id },
        data,
        select: discoveryTrailRouteSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_TRAIL_ROUTE_UPDATED",
          entityType: "DiscoveryTrailRoute",
          entityId: existing.id,
          entityLabel: updated.name,
          oldValue: toAuditValue(existing),
          newValue: toAuditValue(updated),
          metadata: { source: "discovery-trail-route-management" },
        },
        select: { id: true },
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    if (isUniqueConstraintError(error)) throw typeSlugExistsError();
    throw error;
  }
}

export async function disableDiscoveryTrailRoute(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryTrailRoute> {
  return setDiscoveryTrailRouteActive(client, actor, typeId, false);
}

export async function enableDiscoveryTrailRoute(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryTrailRoute> {
  return setDiscoveryTrailRouteActive(client, actor, typeId, true);
}

export function normalizeDiscoveryTrailRouteSlug(value: string): string {
  const slug = value
    .trim()
    .toLocaleLowerCase("en-US")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");

  if (!slug || slug.length > MAX_SLUG_LENGTH) {
    throw validationError(
      `Slug is required and must normalize to ${MAX_SLUG_LENGTH} characters or fewer.`,
    );
  }

  return slug;
}

async function setDiscoveryTrailRouteActive(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
  isActive: boolean,
): Promise<ManagedDiscoveryTrailRoute> {
  authorize(actor, "AREA_DISABLE");

  return runSerializableTransaction(client, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "AREA_DISABLE");
    const existing = await findDiscoveryTrailRoute(transaction, typeId);

    if (existing.isActive === isActive) return existing;

    const updated = await transaction.discoveryTrailRoute.update({
      where: { id: existing.id },
      data: { isActive },
      select: discoveryTrailRouteSelect,
    });

    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: isActive
          ? "DISCOVERY_TRAIL_ROUTE_ENABLED"
          : "DISCOVERY_TRAIL_ROUTE_DISABLED",
        entityType: "DiscoveryTrailRoute",
        entityId: existing.id,
        entityLabel: existing.name,
        oldValue: { isActive: existing.isActive },
        newValue: { isActive },
        metadata: { source: "discovery-trail-route-management" },
      },
      select: { id: true },
    });

    return updated;
  });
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
    throw new AuthError(
      "NOT_AUTHENTICATED",
      "Authentication is required.",
      401,
    );
  }

  authorize(toAuthUser(record), permission);
}

async function findDiscoveryTrailRoute(
  transaction: Prisma.TransactionClient,
  typeId: string,
): Promise<ManagedDiscoveryTrailRoute> {
  const type = await transaction.discoveryTrailRoute.findUnique({
    where: { id: typeId },
    select: discoveryTrailRouteSelect,
  });

  if (!type) throw typeNotFoundError();
  return type;
}

async function assertSlugAvailable(
  transaction: Prisma.TransactionClient,
  slug: string,
  currentTypeId?: string,
): Promise<void> {
  const existing = await transaction.discoveryTrailRoute.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (existing && existing.id !== currentTypeId) {
    throw typeSlugExistsError();
  }
}

function normalizeName(value: string): string {
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!name || name.length > MAX_NAME_LENGTH || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw validationError(
      `Name is required and must be ${MAX_NAME_LENGTH} characters or fewer.`,
    );
  }
  return name;
}

function normalizeDescription(
  value: string | null | undefined,
): string | null {
  const description = value?.trim() ?? "";
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw validationError(
      `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`,
    );
  }
  return description || null;
}

function toAuditValue(type: ManagedDiscoveryTrailRoute) {
  return {
    name: type.name,
    slug: type.slug,
    description: type.description,
    isActive: type.isActive,
  };
}

function getDiscoveryTrailRouteOrderBy(
  sortBy: NonNullable<DiscoveryTrailRouteListInput["sortBy"]>,
  sortOrder: NonNullable<DiscoveryTrailRouteListInput["sortOrder"]>,
): Prisma.DiscoveryTrailRouteOrderByWithRelationInput {
  switch (sortBy) {
    case "slug":
      return { slug: sortOrder };
    case "isActive":
      return { isActive: sortOrder };
    case "createdAt":
      return { createdAt: sortOrder };
    case "updatedAt":
      return { updatedAt: sortOrder };
    case "name":
    default:
      return { name: sortOrder };
  }
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

async function runSerializableTransaction<T>(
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
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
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
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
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

function typeNotFoundError(): AuthError {
  return new AuthError("TRAIL_ROUTE_NOT_FOUND", "Trail Route was not found.", 404);
}

function typeSlugExistsError(): AuthError {
  return new AuthError(
    "TRAIL_ROUTE_CONFLICT",
    "A Trail Route with that name or slug already exists.",
    409,
  );
}

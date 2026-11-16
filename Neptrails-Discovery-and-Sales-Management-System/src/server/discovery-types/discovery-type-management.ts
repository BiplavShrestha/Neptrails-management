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
const MAX_NAME_LENGTH = 200;
const MAX_SLUG_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 10_000;

const discoveryTypeSelect = Prisma.validator<Prisma.DiscoveryTypeSelect>()({
  id: true,
  name: true,
  slug: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
});

export type ManagedDiscoveryType = Prisma.DiscoveryTypeGetPayload<{
  select: typeof discoveryTypeSelect;
}>;

export type DiscoveryTypeListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  isActive?: boolean;
  sortBy?: "name" | "slug" | "isActive" | "createdAt" | "updatedAt";
  sortOrder?: "asc" | "desc";
};

export type DiscoveryTypeListResult = {
  types: ManagedDiscoveryType[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type CreateDiscoveryTypeInput = {
  name: string;
  slug: string;
  description?: string | null;
};

export type UpdateDiscoveryTypeInput = {
  name?: string;
  slug?: string;
  description?: string | null;
};

export async function listDiscoveryTypes(
  client: PrismaClient,
  actor: AuthUser,
  input: DiscoveryTypeListInput = {},
): Promise<DiscoveryTypeListResult> {
  authorize(actor, "TYPE_VIEW");

  const page = Math.min(
    normalizePositiveInteger(input.page, 1),
    MAX_TYPE_LIST_PAGE,
  );
  const pageSize = Math.min(normalizePositiveInteger(input.pageSize, 20), 100);
  const search = input.search?.trim().slice(0, MAX_NAME_LENGTH);
  const where: Prisma.DiscoveryTypeWhereInput = {
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
    ...(search
      ? { name: { contains: search, mode: "insensitive" } }
      : {}),
  };
  const orderBy = getDiscoveryTypeOrderBy(
    input.sortBy ?? "name",
    input.sortOrder ?? "asc",
  );

  const [records, total] = await Promise.all([
    client.discoveryType.findMany({
      where,
      select: discoveryTypeSelect,
      orderBy: [orderBy, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.discoveryType.count({ where }),
  ]);

  return {
    types: records,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function getDiscoveryType(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryType> {
  authorize(actor, "TYPE_VIEW");

  const type = await client.discoveryType.findUnique({
    where: { id: typeId },
    select: discoveryTypeSelect,
  });

  if (!type) throw typeNotFoundError();
  return type;
}

export async function createDiscoveryType(
  client: PrismaClient,
  actor: AuthUser,
  input: CreateDiscoveryTypeInput,
): Promise<ManagedDiscoveryType> {
  authorize(actor, "TYPE_CREATE");

  const name = normalizeName(input.name);
  const slug = normalizeDiscoveryTypeSlug(input.slug);
  const description = normalizeDescription(input.description);

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await assertActorStillAuthorized(transaction, actor.id, "TYPE_CREATE");
      await assertSlugAvailable(transaction, slug);

      const type = await transaction.discoveryType.create({
        data: {
          name,
          slug,
          description,
          isActive: true,
        },
        select: discoveryTypeSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_TYPE_CREATED",
          entityType: "DiscoveryType",
          entityId: type.id,
          entityLabel: type.name,
          newValue: toAuditValue(type),
          metadata: { source: "discovery-type-management" },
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

export async function updateDiscoveryType(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
  input: UpdateDiscoveryTypeInput,
): Promise<ManagedDiscoveryType> {
  authorize(actor, "TYPE_EDIT");

  const data: {
    name?: string;
    slug?: string;
    description?: string | null;
  } = {};
  if (input.name !== undefined) data.name = normalizeName(input.name);
  if (input.slug !== undefined) {
    data.slug = normalizeDiscoveryTypeSlug(input.slug);
  }
  if (input.description !== undefined) {
    data.description = normalizeDescription(input.description);
  }
  if (Object.keys(data).length === 0) {
    throw validationError("No Discovery Type changes were supplied.");
  }

  try {
    return await runSerializableTransaction(client, async (transaction) => {
      await assertActorStillAuthorized(transaction, actor.id, "TYPE_EDIT");
      const existing = await findDiscoveryType(transaction, typeId);

      if (data.slug && data.slug !== existing.slug) {
        await assertSlugAvailable(transaction, data.slug, existing.id);
      }

      const updated = await transaction.discoveryType.update({
        where: { id: existing.id },
        data,
        select: discoveryTypeSelect,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "DISCOVERY_TYPE_UPDATED",
          entityType: "DiscoveryType",
          entityId: existing.id,
          entityLabel: updated.name,
          oldValue: toAuditValue(existing),
          newValue: toAuditValue(updated),
          metadata: { source: "discovery-type-management" },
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

export async function disableDiscoveryType(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryType> {
  return setDiscoveryTypeActive(client, actor, typeId, false);
}

export async function enableDiscoveryType(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
): Promise<ManagedDiscoveryType> {
  return setDiscoveryTypeActive(client, actor, typeId, true);
}

export function normalizeDiscoveryTypeSlug(value: string): string {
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

async function setDiscoveryTypeActive(
  client: PrismaClient,
  actor: AuthUser,
  typeId: string,
  isActive: boolean,
): Promise<ManagedDiscoveryType> {
  authorize(actor, "TYPE_DISABLE");

  return runSerializableTransaction(client, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "TYPE_DISABLE");
    const existing = await findDiscoveryType(transaction, typeId);

    if (existing.isActive === isActive) return existing;

    const updated = await transaction.discoveryType.update({
      where: { id: existing.id },
      data: { isActive },
      select: discoveryTypeSelect,
    });

    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: isActive
          ? "DISCOVERY_TYPE_ENABLED"
          : "DISCOVERY_TYPE_DISABLED",
        entityType: "DiscoveryType",
        entityId: existing.id,
        entityLabel: existing.name,
        oldValue: { isActive: existing.isActive },
        newValue: { isActive },
        metadata: { source: "discovery-type-management" },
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

async function findDiscoveryType(
  transaction: Prisma.TransactionClient,
  typeId: string,
): Promise<ManagedDiscoveryType> {
  const type = await transaction.discoveryType.findUnique({
    where: { id: typeId },
    select: discoveryTypeSelect,
  });

  if (!type) throw typeNotFoundError();
  return type;
}

async function assertSlugAvailable(
  transaction: Prisma.TransactionClient,
  slug: string,
  currentTypeId?: string,
): Promise<void> {
  const existing = await transaction.discoveryType.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (existing && existing.id !== currentTypeId) {
    throw typeSlugExistsError();
  }
}

function normalizeName(value: string): string {
  const name = value.trim();
  if (!name || name.length > MAX_NAME_LENGTH) {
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

function toAuditValue(type: ManagedDiscoveryType) {
  return {
    name: type.name,
    slug: type.slug,
    description: type.description,
    isActive: type.isActive,
  };
}

function getDiscoveryTypeOrderBy(
  sortBy: NonNullable<DiscoveryTypeListInput["sortBy"]>,
  sortOrder: NonNullable<DiscoveryTypeListInput["sortOrder"]>,
): Prisma.DiscoveryTypeOrderByWithRelationInput {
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
  return new AuthError("TYPE_NOT_FOUND", "Discovery Type was not found.", 404);
}

function typeSlugExistsError(): AuthError {
  return new AuthError(
    "TYPE_SLUG_EXISTS",
    "A Discovery Type with that slug already exists.",
    409,
  );
}

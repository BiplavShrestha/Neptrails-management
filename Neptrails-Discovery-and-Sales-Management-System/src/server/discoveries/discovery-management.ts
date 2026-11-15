import { CURRENT_DISCOVERY_WHERE, rejectedFromStatus, type ActiveDiscoveryStatus } from "@/lib/discovery-workflow";
import {
  DiscoveryAreaAssignmentSource,
  DiscoveryAreaAssignmentStatus,
  DiscoveryStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";
import { changedPhoneSlots, countPhoneContacts, phoneContactsUpdateSchema, readPhoneContacts, type DiscoveryPhoneContactsResponse, type PhoneContactsUpdate } from "@/lib/discovery-phone-contacts";
import { discoverySearchWhere, type DiscoverySearchMode } from "./discovery-search";
import { DISCOVERY_FIELD_LABELS } from "@/lib/discovery-fields";
import { trailRouteIdsSchema } from "@/lib/trail-routes";

import {
  readDiscoveryLocations,
  validateDiscoveryLocation,
  writeDiscoveryLocation,
  type DiscoveryLocation,
} from "./discovery-gis";
import { queueAreaDetection } from "@/server/discovery/area-detection";

const MAX_LIST_PAGE = 100_000;
const DEFAULT_PAGE_SIZE = 20;
const MAX_IMAGE_ITEMS = 100;
const MAX_IMAGE_JSON_LENGTH = 100_000;
const MAX_JSON_DEPTH = 8;
const MAX_JSON_OBJECT_KEYS = 100;

const relationSummarySelect = {
  id: true,
  name: true,
  slug: true,
  isActive: true,
} as const;

const discoveryCoreSelect = Prisma.validator<Prisma.DiscoverySelect>()({
  id: true,
  fid: true,
  onboardingLikelihood: true,
  finalpointFid: true,
  sourceDiscoveryId: true,
  name: true,
  propertyName: true,
  ownerContactName: true,
  typeId: true,
  type: { select: relationSummarySelect },
  phone: true,
  phoneContacts: true,
  address: true,
  details: true,
  areaId: true,
  area: { select: { ...relationSummarySelect, geographicContext: true } },
  areaAssignmentStatus: true,
  areaAssignmentSource: true,
  locationRevision: true,
  trailRoutes: true,
  trailRouteLinks: { select: { trailRoute: { select: relationSummarySelect } }, orderBy: { trailRoute: { name: "asc" } } },
  photos: true,
  discoveryListingImages: true,
  informationImages: true,
  status: true,
  statusHistory: {
    select: { previousStatus: true, newStatus: true },
    orderBy: [{ changedAt: "desc" }, { id: "desc" }],
    take: 1,
  },
  ownerName: true,
  ownerPhone: true,
  createdAt: true,
  updatedAt: true,
});

type DiscoveryRecord = Prisma.DiscoveryGetPayload<{
  select: typeof discoveryCoreSelect;
}>;

export type DiscoveryRelationSummary = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
};

export type DiscoveryImageSummary = {
  present: boolean;
  count: number | null;
};

export type ManagedDiscoverySummary = Omit<
  DiscoveryRecord,
  | "details"
  | "photos"
  | "discoveryListingImages"
  | "informationImages"
  | "ownerName"
  | "ownerPhone"
  | "phoneContacts"
  | "trailRouteLinks"
  | "statusHistory"
> & {
  rejectedFromStatus: ActiveDiscoveryStatus | null;
  assignedTrailRoutes: DiscoveryRelationSummary[];
  hasLocation: boolean;
  primaryPhone: string | null;
  phoneContactCount: number;
  images: {
    photos: DiscoveryImageSummary;
    discoveryListingImages: DiscoveryImageSummary;
    informationImages: DiscoveryImageSummary;
  };
};

export type ManagedDiscoveryDetail = Omit<DiscoveryRecord, "trailRouteLinks" | "statusHistory"> & {
  assignedTrailRoutes: DiscoveryRelationSummary[];
  location: DiscoveryLocation | null;
  rejectedFromStatus: ActiveDiscoveryStatus | null;
};

export type DiscoveryListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  searchMode?: DiscoverySearchMode;
  onboardingLikelihood?: number;
  typeId?: string;
  areaId?: string;
  areaIds?: string[];
  areaAssignmentStatus?: DiscoveryAreaAssignmentStatus;
  trailRouteId?: string;
  status?: DiscoveryStatus;
  sortBy?: "propertyName" | "name" | "createdAt" | "updatedAt" | "status" | "fid" | "onboardingLikelihood";
  sortOrder?: "asc" | "desc";
};

export type DiscoveryListResult = {
  discoveries: ManagedDiscoverySummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type DiscoveryImageInput = unknown[] | null;

export type CreateDiscoveryInput = {
  onboardingLikelihood?: number | null;
  finalpointFid?: string | null;
  name?: string | null;
  propertyName?: string | null;
  ownerContactName?: string | null;
  typeId?: string | null;
  phone?: string | null;
  address?: string | null;
  details?: string | null;
  areaId?: string | null;
  trailRouteIds?: string[];
  location?: DiscoveryLocation | null;
  photos?: DiscoveryImageInput;
  discoveryListingImages?: DiscoveryImageInput;
  informationImages?: DiscoveryImageInput;
};

export type UpdateDiscoveryInput = CreateDiscoveryInput;

export type DiscoveryAssignmentOptions = {
  types: DiscoveryRelationSummary[];
  areas: DiscoveryRelationSummary[];
  trailRoutes: DiscoveryRelationSummary[];
};

export async function listDiscoveries(
  client: PrismaClient,
  actor: AuthUser,
  input: DiscoveryListInput = {},
): Promise<DiscoveryListResult> {
  authorize(actor, "DISCOVERY_VIEW");

  const page = Math.min(normalizePositiveInteger(input.page, 1), MAX_LIST_PAGE);
  const pageSize = Math.min(
    normalizePositiveInteger(input.pageSize, DEFAULT_PAGE_SIZE),
    100,
  );
  const where: Prisma.DiscoveryWhereInput = {
    ...CURRENT_DISCOVERY_WHERE,
    AND: [CURRENT_DISCOVERY_WHERE],
    ...(input.typeId ? { typeId: input.typeId } : {}),
    ...(input.areaIds?.length ? { areaId: { in: input.areaIds } } : input.areaId ? { areaId: input.areaId } : {}),
    ...(input.areaAssignmentStatus ? { areaAssignmentStatus: input.areaAssignmentStatus } : {}),
    ...(input.trailRouteId ? { trailRouteLinks: { some: { trailRouteId: input.trailRouteId } } } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.onboardingLikelihood ? { onboardingLikelihood: input.onboardingLikelihood } : {}),
    ...discoverySearchWhere(input.search, input.searchMode),
  };

  const [records, total] = await Promise.all([
    client.discovery.findMany({
      where,
      select: discoveryCoreSelect,
      orderBy: [
        getDiscoveryOrderBy(
          input.sortBy ?? "updatedAt",
          input.sortOrder ?? "desc",
        ),
        { id: "asc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.discovery.count({ where }),
  ]);
  const locations = await readDiscoveryLocations(
    client,
    records.map(({ id }) => id),
  );

  return {
    discoveries: records.map((record) =>
      toDiscoverySummary(record, locations.get(record.id) ?? null),
    ),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function getDiscovery(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
): Promise<ManagedDiscoveryDetail> {
  authorize(actor, "DISCOVERY_VIEW");
  return loadDiscoveryDetail(client, discoveryId);
}

export async function getDiscoveryPhoneContacts(client: PrismaClient, actor: AuthUser, discoveryId: string): Promise<DiscoveryPhoneContactsResponse> {
  return toPhoneContactsResponse(await getDiscovery(client, actor, discoveryId));
}

export async function updateDiscoveryPhoneContacts(client: PrismaClient, actor: AuthUser, discoveryId: string, input: PhoneContactsUpdate): Promise<DiscoveryPhoneContactsResponse> {
  authorize(actor, "DISCOVERY_EDIT");
  const parsed = phoneContactsUpdateSchema.safeParse(input);
  if (!parsed.success) throw validationError("Enter valid grouped contacts. Numbers may have up to 100 characters and information up to 500. App details require a number.");
  const { contacts, expectedContacts } = parsed.data;
  return runSerializableTransaction(client, async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_EDIT");
    const existing = await loadDiscoveryDetail(transaction, discoveryId);
    const previous = readPhoneContacts(existing.phoneContacts, existing.phone);
    if (changedPhoneSlots(previous, expectedContacts).length) {
      throw new AuthError("DISCOVERY_CONTACTS_CHANGED", "These contacts changed since you opened the page. Reload the saved contacts before saving again.", 409);
    }
    const changedSlots = changedPhoneSlots(previous, contacts);
    if (!changedSlots.length) return toPhoneContactsResponse(existing);
    await transaction.discovery.update({ where: { id: discoveryId }, data: { phoneContacts: contacts, updatedById: actor.id }, select: { id: true } });
    await transaction.auditLog.create({ data: {
      actorId: actor.id, action: "DISCOVERY_PHONE_CONTACTS_UPDATED", entityType: "Discovery", entityId: discoveryId,
      entityLabel: getDiscoveryLabel(existing),
      oldValue: { filledSlots: countPhoneContacts(previous) },
      newValue: { filledSlots: countPhoneContacts(contacts) },
      metadata: { source: "discovery-phone-contacts", changedSlots },
    }, select: { id: true } });
    return toPhoneContactsResponse(await loadDiscoveryDetail(transaction, discoveryId));
  });
}

function toPhoneContactsResponse(discovery: ManagedDiscoveryDetail): DiscoveryPhoneContactsResponse {
  return {
    discovery: { id: discovery.id, fid: discovery.fid, name: discovery.name, propertyName: discovery.propertyName, ownerContactName: discovery.ownerContactName, sourcePhone: discovery.phone, status: discovery.status },
    contacts: readPhoneContacts(discovery.phoneContacts, discovery.phone),
    usingSourcePhone: discovery.phoneContacts == null && Boolean(discovery.phone),
  };
}

export async function getDiscoveryAssignmentOptions(
  client: PrismaClient,
  actor: AuthUser,
): Promise<DiscoveryAssignmentOptions> {
  authorizeAnyDiscoveryAccess(actor);
  const [types, areas, trailRoutes] = await Promise.all([
    client.discoveryType.findMany({
      select: relationSummarySelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    client.discoveryArea.findMany({
      where: { isActive: true, archivedAt: null, reviewStatus: { not: "ARCHIVED" } },
      select: { ...relationSummarySelect, geographicContext: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    client.discoveryTrailRoute.findMany({ select: relationSummarySelect, orderBy: [{ name: "asc" }, { id: "asc" }] }),
  ]);
  return { types, areas, trailRoutes };
}

export async function createDiscovery(
  client: PrismaClient,
  actor: AuthUser,
  input: CreateDiscoveryInput,
): Promise<ManagedDiscoveryDetail> {
  authorize(actor, "DISCOVERY_CREATE");
  const normalized = normalizeDiscoveryInput(input);

  return runSerializableTransaction(client, async (transaction) => {
    await assertActorStillAuthorized(
      transaction,
      actor.id,
      "DISCOVERY_CREATE",
    );
    await validateNewAssignments(
      transaction,
      normalized.typeId,
      normalized.areaId,
    );

    await validateTrailRouteAssignments(transaction, normalized.trailRouteIds ?? [], []);
    const created = await transaction.discovery.create({
      data: {
        onboardingLikelihood: normalized.onboardingLikelihood,
        finalpointFid: normalized.finalpointFid,
        name: normalized.name,
        propertyName: normalized.propertyName,
        ownerContactName: normalized.ownerContactName,
        typeId: normalized.typeId,
        phone: normalized.phone,
      address: normalized.address,
      details: normalized.details,
      areaId: normalized.areaId,
      areaAssignmentStatus: normalized.areaId
        ? DiscoveryAreaAssignmentStatus.VERIFIED
        : normalized.location
          ? DiscoveryAreaAssignmentStatus.DETECTING
          : DiscoveryAreaAssignmentStatus.UNASSIGNED,
      areaAssignmentSource: normalized.areaId
        ? DiscoveryAreaAssignmentSource.MANUAL
        : null,

        ...(normalized.photos !== undefined
          ? { photos: toNullableJsonInput(normalized.photos) }
          : {}),
        ...(normalized.discoveryListingImages !== undefined
          ? {
              discoveryListingImages: toNullableJsonInput(
                normalized.discoveryListingImages,
              ),
            }
          : {}),
        ...(normalized.informationImages !== undefined
          ? {
              informationImages: toNullableJsonInput(
                normalized.informationImages,
              ),
            }
          : {}),
        createdById: actor.id,
        updatedById: actor.id,
      },
      select: { id: true },
    });

    if (normalized.location !== undefined) {
      await writeDiscoveryLocation(
        transaction,
        created.id,
        normalized.location,
      );
    }
    if (normalized.areaId) {
      await transaction.discoveryAreaAssignmentHistory.create({
        data: {
          discoveryId: created.id,
          newAreaId: normalized.areaId,
          source: DiscoveryAreaAssignmentSource.MANUAL,
          status: DiscoveryAreaAssignmentStatus.VERIFIED,
          action: "MANUAL_AREA_ASSIGNED",
          actorId: actor.id,
        },
        select: { id: true },
      });
    }
    if (normalized.location) {
      await queueAreaDetection(transaction, {
        discoveryId: created.id,
        coordinates: normalized.location,
        locationRevision: 0,
        requestedById: actor.id,
      });
    }
    await replaceTrailRouteAssignments(transaction, created.id, normalized.trailRouteIds);
    const discovery = await loadDiscoveryDetail(transaction, created.id);
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_CREATED",
        entityType: "Discovery",
        entityId: discovery.id,
        entityLabel: getDiscoveryLabel(discovery),
        newValue: toDiscoveryAuditValue(discovery),
        metadata: {
          source: "discovery-management",
          fields: suppliedFields(input),
        },
      },
      select: { id: true },
    });
    return discovery;
  });
}

export async function updateDiscovery(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: UpdateDiscoveryInput,
): Promise<ManagedDiscoveryDetail> {
  authorize(actor, "DISCOVERY_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Discovery changes were supplied.");
  }
  const normalized = normalizeDiscoveryInput(input, true);

  return runSerializableTransaction(client, async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_EDIT");
    const existing = await loadDiscoveryDetail(transaction, discoveryId);
    const typeChanged = hasOwn(input, "typeId") && normalized.typeId !== existing.typeId;
    const areaChanged = hasOwn(input, "areaId") && normalized.areaId !== existing.areaId;
    const locationChanged = hasOwn(input, "location") && !sameLocation(normalized.location ?? null, existing.location);
    const clearAreaForDetection = areaChanged && !normalized.areaId && Boolean(
      locationChanged ? normalized.location : existing.location,
    );
    const shouldQueueDetection = locationChanged || clearAreaForDetection;
    const nextAreaId = areaChanged ? normalized.areaId ?? null : existing.areaId;
    const nextAssignmentSource = areaChanged
      ? nextAreaId ? DiscoveryAreaAssignmentSource.MANUAL : null
      : existing.areaAssignmentSource;
    let nextAssignmentStatus = existing.areaAssignmentStatus;
    if (areaChanged) {
      nextAssignmentStatus = nextAreaId
        ? DiscoveryAreaAssignmentStatus.VERIFIED
        : (locationChanged ? normalized.location : existing.location)
          ? DiscoveryAreaAssignmentStatus.DETECTING
          : DiscoveryAreaAssignmentStatus.UNASSIGNED;
    }
    if (locationChanged) {
      nextAssignmentStatus = nextAreaId && nextAssignmentSource === DiscoveryAreaAssignmentSource.MANUAL
        ? DiscoveryAreaAssignmentStatus.VERIFIED
        : normalized.location
          ? DiscoveryAreaAssignmentStatus.DETECTING
          : nextAreaId ? DiscoveryAreaAssignmentStatus.NEEDS_VERIFICATION : DiscoveryAreaAssignmentStatus.UNASSIGNED;
    }
    await validateNewAssignments(
      transaction,
      typeChanged ? normalized.typeId : undefined,
      areaChanged ? normalized.areaId : undefined,
    );

    if (normalized.trailRouteIds !== undefined) {
      await validateTrailRouteAssignments(transaction, normalized.trailRouteIds, existing.assignedTrailRoutes.map((route) => route.id));
      await replaceTrailRouteAssignments(transaction, existing.id, normalized.trailRouteIds);
    }
    const data: Prisma.DiscoveryUncheckedUpdateInput = {
      ...(hasOwn(input, "onboardingLikelihood") ? { onboardingLikelihood: normalized.onboardingLikelihood } : {}),
      ...(hasOwn(input, "finalpointFid")
        ? { finalpointFid: normalized.finalpointFid }
        : {}),
      ...(hasOwn(input, "name") ? { name: normalized.name } : {}),
      ...(hasOwn(input, "ownerContactName") ? { ownerContactName: normalized.ownerContactName } : {}),
      ...(hasOwn(input, "propertyName")
        ? { propertyName: normalized.propertyName }
        : {}),
      ...(hasOwn(input, "typeId") ? { typeId: normalized.typeId } : {}),
      ...(hasOwn(input, "phone") ? { phone: normalized.phone } : {}),
      ...(hasOwn(input, "address") ? { address: normalized.address } : {}),
      ...(hasOwn(input, "details") ? { details: normalized.details } : {}),
      ...(areaChanged ? {
        areaId: normalized.areaId,
        areaAssignmentSource: nextAssignmentSource,
      } : {}),
      ...(areaChanged || locationChanged ? {
        areaAssignmentStatus: nextAssignmentStatus,
      } : {}),
      ...(shouldQueueDetection ? { locationRevision: { increment: 1 } } : {}),

      ...(hasOwn(input, "photos")
        ? { photos: toNullableJsonInput(normalized.photos) }
        : {}),
      ...(hasOwn(input, "discoveryListingImages")
        ? {
            discoveryListingImages: toNullableJsonInput(
              normalized.discoveryListingImages,
            ),
          }
        : {}),
      ...(hasOwn(input, "informationImages")
        ? {
            informationImages: toNullableJsonInput(
              normalized.informationImages,
            ),
          }
        : {}),
      updatedById: actor.id,
    };
    await transaction.discovery.update({
      where: { id: existing.id },
      data,
      select: { id: true },
    });
    if (hasOwn(input, "location")) {
      await writeDiscoveryLocation(
        transaction,
        existing.id,
        normalized.location ?? null,
      );
    }

    if (areaChanged || locationChanged) {
      const nextLocationRevision = existing.locationRevision + (shouldQueueDetection ? 1 : 0);
      if (areaChanged || nextAssignmentStatus !== existing.areaAssignmentStatus) {
        await transaction.discoveryAreaAssignmentHistory.create({
          data: {
            discoveryId: existing.id,
            previousAreaId: existing.areaId,
            newAreaId: nextAreaId,
            source: nextAssignmentSource,
            status: nextAssignmentStatus,
            action: areaChanged ? "MANUAL_AREA_ASSIGNED" : "AREA_COORDINATES_CHANGED",
            actorId: actor.id,
          },
          select: { id: true },
        });
      }
      const coordinates = locationChanged ? normalized.location ?? null : existing.location;
      if (shouldQueueDetection && coordinates) {
        await queueAreaDetection(transaction, {
          discoveryId: existing.id,
          coordinates,
          locationRevision: nextLocationRevision,
          requestedById: actor.id,
        });
      }
    }

    const updated = await loadDiscoveryDetail(transaction, existing.id);
    await transaction.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DISCOVERY_UPDATED",
        entityType: "Discovery",
        entityId: updated.id,
        entityLabel: getDiscoveryLabel(updated),
        oldValue: toDiscoveryAuditValue(existing),
        newValue: toDiscoveryAuditValue(updated),
        metadata: {
          source: "discovery-management",
          changedFields: suppliedFields(input),
        },
      },
      select: { id: true },
    });
    return updated;
  });
}

type NormalizedDiscoveryInput = CreateDiscoveryInput;

function normalizeDiscoveryInput(
  input: CreateDiscoveryInput,
  partial = false,
): NormalizedDiscoveryInput {
  const output: NormalizedDiscoveryInput = {};
  if (hasOwn(input, "fid")) throw validationError("FID is assigned automatically and cannot be edited.");
  if (hasOwn(input, "onboardingLikelihood")) {
    const value = input.onboardingLikelihood;
    if (value !== null && (!Number.isInteger(value) || value! < 1 || value! > 5)) {
      throw validationError("Onboarding likelihood must be a level from 1 to 5, or null.");
    }
    output.onboardingLikelihood = value;
  }
  copyText(input, output, "finalpointFid", 500, "finalpoint_fid", partial);
  copyText(input, output, "name", 500, DISCOVERY_FIELD_LABELS.name, partial);
  copyText(input, output, "propertyName", 500, DISCOVERY_FIELD_LABELS.propertyName, partial);
  copyText(input, output, "ownerContactName", 500, DISCOVERY_FIELD_LABELS.ownerContactName, partial);
  copyText(input, output, "phone", 100, "Phone", partial);
  copyText(input, output, "address", 2_000, DISCOVERY_FIELD_LABELS.address, partial);
  copyText(input, output, "details", 50_000, DISCOVERY_FIELD_LABELS.details, partial);
  if (hasOwn(input, "typeId") || !partial) output.typeId = input.typeId ?? null;
  if (hasOwn(input, "areaId") || !partial) output.areaId = input.areaId ?? null;
  if (hasOwn(input, "trailRoutes")) throw validationError("Select existing Trail Routes using trailRouteIds.");
  if (hasOwn(input, "trailRouteIds")) {
    const routes = trailRouteIdsSchema.safeParse(input.trailRouteIds);
    if (!routes.success) throw validationError("Select up to 20 existing Trail Routes.");
    output.trailRouteIds = routes.data;
  }
  if (hasOwn(input, "location")) {
    output.location = input.location
      ? validateDiscoveryLocation(input.location)
      : null;
  }
  for (const field of [
    "photos",
    "discoveryListingImages",
    "informationImages",
  ] as const) {
    if (hasOwn(input, field)) {
      output[field] = validateImageJson(input[field], field);
    }
  }
  return output;
}

function copyText<K extends keyof CreateDiscoveryInput>(
  input: CreateDiscoveryInput,
  output: CreateDiscoveryInput,
  key: K,
  maxLength: number,
  label: string,
  partial: boolean,
): void {
  if (!hasOwn(input, key) && partial) return;
  const value = input[key];
  if (value !== null && value !== undefined && typeof value !== "string") {
    throw validationError(`${label} must be text.`);
  }
  const normalized = typeof value === "string" ? value.trim() : "";
  if (normalized.length > maxLength) {
    throw validationError(`${label} must be ${maxLength} characters or fewer.`);
  }
  (output as Record<string, unknown>)[key] = normalized || null;
}

export function validateImageJson(
  value: DiscoveryImageInput | undefined,
  label = "image JSON",
): DiscoveryImageInput | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Array.isArray(value)) {
    throw validationError(`${label} must be a JSON array or null.`);
  }
  if (value.length > MAX_IMAGE_ITEMS) {
    throw validationError(`${label} may contain at most ${MAX_IMAGE_ITEMS} items.`);
  }
  let serialized: string;
  try {
    assertBoundedJson(value, 0);
    serialized = JSON.stringify(value);
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw validationError(`${label} must contain valid JSON values.`);
  }
  if (serialized.length > MAX_IMAGE_JSON_LENGTH) {
    throw validationError(
      `${label} must be ${MAX_IMAGE_JSON_LENGTH} characters or fewer when serialized.`,
    );
  }
  return value;
}

function assertBoundedJson(value: unknown, depth: number): void {
  if (depth > MAX_JSON_DEPTH) {
    throw validationError(`Image JSON may be nested at most ${MAX_JSON_DEPTH} levels.`);
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw validationError("Image JSON numbers must be finite.");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_IMAGE_ITEMS) {
      throw validationError(`Image JSON arrays may contain at most ${MAX_IMAGE_ITEMS} items.`);
    }
    value.forEach((item) => assertBoundedJson(item, depth + 1));
    return;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length > MAX_JSON_OBJECT_KEYS) {
      throw validationError(
        `Image JSON objects may contain at most ${MAX_JSON_OBJECT_KEYS} keys.`,
      );
    }
    entries.forEach(([, item]) => assertBoundedJson(item, depth + 1));
    return;
  }
  throw validationError("Image JSON contains an unsupported value.");
}

async function validateTrailRouteAssignments(transaction: Prisma.TransactionClient, ids: string[], existingIds: string[]) {
  if (!ids.length) return;
  const routes = await transaction.discoveryTrailRoute.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true } });
  if (routes.length !== ids.length) throw validationError("One or more Trail Routes were not found.");
  if (routes.some((route) => !route.isActive && !existingIds.includes(route.id))) {
    throw validationError("Select active Trail Routes. Existing inactive assignments may be kept or removed.");
  }
}

async function replaceTrailRouteAssignments(transaction: Prisma.TransactionClient, discoveryId: string, ids: string[] | undefined) {
  if (ids === undefined) return; // Omitted PATCH preserves concurrent/current assignments.
  await transaction.discoveryTrailRouteAssignment.deleteMany({ where: { discoveryId, trailRouteId: { notIn: ids } } });
  if (ids.length) await transaction.discoveryTrailRouteAssignment.createMany({ data: ids.map((trailRouteId) => ({ discoveryId, trailRouteId })), skipDuplicates: true });
}

async function validateNewAssignments(
  transaction: Prisma.TransactionClient,
  typeId: string | null | undefined,
  areaId: string | null | undefined,
): Promise<void> {
  if (typeId) {
    const type = await transaction.discoveryType.findUnique({
      where: { id: typeId },
      select: { isActive: true },
    });
    if (!type) {
      throw new AuthError(
        "DISCOVERY_TYPE_NOT_FOUND",
        "Discovery Type was not found.",
        404,
      );
    }
    if (!type.isActive) {
      throw new AuthError(
        "DISCOVERY_TYPE_INACTIVE",
        "Select an active Discovery Type.",
        409,
      );
    }
  }
  if (areaId) {
    const area = await transaction.discoveryArea.findUnique({
      where: { id: areaId },
      select: { isActive: true, archivedAt: true, reviewStatus: true },
    });
    if (!area) {
      throw new AuthError(
        "DISCOVERY_AREA_NOT_FOUND",
        "Discovery Area was not found.",
        404,
      );
    }
    if (!area.isActive || area.archivedAt || area.reviewStatus === "ARCHIVED") {
      throw new AuthError(
        "DISCOVERY_AREA_INACTIVE",
        "Select an active Discovery Area.",
        409,
      );
    }
  }
}

async function loadDiscoveryDetail(
  client: Pick<PrismaClient, "discovery" | "$queryRaw" | "$executeRaw">,
  discoveryId: string,
): Promise<ManagedDiscoveryDetail> {
  const record = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: discoveryCoreSelect,
  });
  if (!record) {
    throw new AuthError(
      "DISCOVERY_NOT_FOUND",
      "Discovery was not found.",
      404,
    );
  }
  const locations = await readDiscoveryLocations(client, [record.id]);
  const { trailRouteLinks, statusHistory, ...fields } = record;
  const assignedTrailRoutes = trailRouteLinks.map((link) => link.trailRoute);
  return { ...fields, assignedTrailRoutes, trailRoutes: assignedTrailRoutes.map((route) => route.name), location: locations.get(record.id) ?? null, rejectedFromStatus: rejectedFromStatus(record.status, statusHistory?.[0]) };
}

function toDiscoverySummary(
  record: DiscoveryRecord,
  location: DiscoveryLocation | null,
): ManagedDiscoverySummary {
  const contacts = readPhoneContacts(record.phoneContacts, record.phone);
  return {
    id: record.id,
    fid: record.fid,
    onboardingLikelihood: record.onboardingLikelihood,
    sourceDiscoveryId: record.sourceDiscoveryId,
    primaryPhone: contacts.hotelPrimary.number || contacts.ownerPrimary.number || contacts.primary.number || null,
    phoneContactCount: countPhoneContacts(contacts),
    finalpointFid: record.finalpointFid,
    name: record.name,
    propertyName: record.propertyName,
    ownerContactName: record.ownerContactName,
    typeId: record.typeId,
    type: record.type,
    phone: record.phone,
    address: record.address,
    areaId: record.areaId,
    area: record.area,
    areaAssignmentStatus: record.areaAssignmentStatus,
    areaAssignmentSource: record.areaAssignmentSource,
    locationRevision: record.locationRevision,
    trailRoutes: record.trailRouteLinks.map((link) => link.trailRoute.name),
    assignedTrailRoutes: record.trailRouteLinks.map((link) => link.trailRoute),
    status: record.status,
    rejectedFromStatus: rejectedFromStatus(record.status, record.statusHistory?.[0]),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    hasLocation: location !== null,
    images: {
      photos: imageSummary(record.photos),
      discoveryListingImages: imageSummary(record.discoveryListingImages),
      informationImages: imageSummary(record.informationImages),
    },
  };
}

function imageSummary(value: Prisma.JsonValue | null): DiscoveryImageSummary {
  return {
    present: value !== null,
    count: Array.isArray(value) ? value.length : null,
  };
}

function toDiscoveryAuditValue(discovery: ManagedDiscoveryDetail) {
  return {
    fid: discovery.fid,
    onboardingLikelihood: discovery.onboardingLikelihood,
    finalpointFid: discovery.finalpointFid,
    sourceDiscoveryId: discovery.sourceDiscoveryId,
    name: discovery.name,
    propertyName: discovery.propertyName,
    typeId: discovery.typeId,
    phone: discovery.phone,
    address: discovery.address,
    areaId: discovery.areaId,
    areaAssignmentStatus: discovery.areaAssignmentStatus,
    areaAssignmentSource: discovery.areaAssignmentSource,
    trailRoutes: discovery.trailRoutes,
    trailRouteIds: discovery.assignedTrailRoutes.map((route) => route.id),
    status: discovery.status,
    hasDetails: Boolean(discovery.details),
    hasLocation: discovery.location !== null,
    images: {
      photos: imageSummary(discovery.photos),
      discoveryListingImages: imageSummary(discovery.discoveryListingImages),
      informationImages: imageSummary(discovery.informationImages),
    },
  };
}

function suppliedFields(input: CreateDiscoveryInput): string[] {
  return Object.keys(input).sort();
}

function getDiscoveryLabel(discovery: Pick<DiscoveryRecord, "propertyName" | "name" | "finalpointFid" | "id">): string {
  return (
    discovery.propertyName ||
    discovery.name ||
    discovery.finalpointFid ||
    discovery.id
  );
}

function toNullableJsonInput(
  value: DiscoveryImageInput | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null || value === undefined
    ? Prisma.DbNull
    : (value as Prisma.InputJsonValue);
}

function sameLocation(left: DiscoveryLocation | null, right: DiscoveryLocation | null): boolean {
  if (left === null || right === null) return left === right;
  return left.latitude === right.latitude && left.longitude === right.longitude;
}

function getDiscoveryOrderBy(
  sortBy: NonNullable<DiscoveryListInput["sortBy"]>,
  sortOrder: NonNullable<DiscoveryListInput["sortOrder"]>,
): Prisma.DiscoveryOrderByWithRelationInput {
  switch (sortBy) {
    case "fid":
      return { fid: sortOrder };
    case "onboardingLikelihood":
      return { onboardingLikelihood: { sort: sortOrder, nulls: "last" } };
    case "propertyName":
      return { propertyName: sortOrder };
    case "name":
      return { name: sortOrder };
    case "createdAt":
      return { createdAt: sortOrder };
    case "status":
      return { status: sortOrder };
    case "updatedAt":
    default:
      return { updatedAt: sortOrder };
  }
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

function authorizeAnyDiscoveryAccess(actor: AuthUser): void {
  assertPasswordChangeState(actor);
  if (
    !["DISCOVERY_VIEW", "DISCOVERY_CREATE", "DISCOVERY_EDIT"].some(
      (permission) => actor.permissions.includes(permission),
    )
  ) {
    throw new AuthError("NOT_AUTHORIZED", "Permission is required.", 403);
  }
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

async function runSerializableTransaction<T>(
  client: PrismaClient,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= AUTH_TRANSACTION_ATTEMPTS; attempt += 1) {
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

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

export { DiscoveryStatus };

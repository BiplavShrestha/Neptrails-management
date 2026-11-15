import { CURRENT_DISCOVERY_STATUSES } from "@/lib/discovery-workflow";
import { z } from "zod";

import { AuthError } from "@/server/auth/errors";
import { trailRouteIdsSchema } from "@/lib/trail-routes";

const optionalText = (maximum: number) =>
  z.string().max(maximum).nullable().optional();
const optionalUuid = z.string().uuid().nullable().optional();
const imageJson = z.array(z.json()).max(100).nullable().optional();
const location = z
  .object({
    latitude: z.number().finite(),
    longitude: z.number().finite(),
  })
  .strict()
  .nullable()
  .optional();

const editableDiscoveryFields = {
  onboardingLikelihood: z.number().int().min(1).max(5).nullable().optional(),
  finalpointFid: optionalText(500),
  name: optionalText(500),
  propertyName: optionalText(500),
  ownerContactName: optionalText(500),
  typeId: optionalUuid,
  phone: optionalText(100),
  address: optionalText(2_000),
  details: optionalText(50_000),
  areaId: optionalUuid,
  trailRouteIds: trailRouteIdsSchema.optional(),
  location,
  photos: imageJson,
  discoveryListingImages: imageJson,
  informationImages: imageJson,
};

export const discoveryListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: emptyAsUndefined(z.string().max(500).optional()),
    searchMode: z.enum(["auto", "fid", "phone", "text", "sourceFid"]).default("auto"),
    onboardingLikelihood: emptyAsUndefined(z.coerce.number().int().min(1).max(5).optional()),
    typeId: emptyAsUndefined(z.string().uuid().optional()),
    areaId: emptyAsUndefined(z.string().uuid().optional()),
    areaIds: emptyAsUndefined(z.string().max(800).optional()),
    areaAssignmentStatus: emptyAsUndefined(z.enum(["DETECTING", "VERIFIED", "NEEDS_VERIFICATION", "UNASSIGNED"]).optional()),
    trailRouteId: emptyAsUndefined(z.string().uuid().optional()),
    status: emptyAsUndefined(z.enum(CURRENT_DISCOVERY_STATUSES).optional()),
    sortBy: z
      .enum(["propertyName", "name", "createdAt", "updatedAt", "status", "fid", "onboardingLikelihood"])
      .default("updatedAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const createDiscoveryRequestSchema = z
  .object(editableDiscoveryFields)
  .strict();

export const updateDiscoveryRequestSchema = z
  .object(editableDiscoveryFields)
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const discoveryIdSchema = z.string().uuid();

export function parseDiscoveryId(value: string): string {
  const parsed = discoveryIdSchema.safeParse(value);
  if (!parsed.success) throw validationError("Invalid Discovery identifier.");
  return parsed.data;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function emptyAsUndefined<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    schema,
  );
}

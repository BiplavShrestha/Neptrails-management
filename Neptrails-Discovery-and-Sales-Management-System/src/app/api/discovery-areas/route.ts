import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoveryArea,
  listDiscoveryAreas,
} from "@/server/discovery/discovery-areas";

export const runtime = "nodejs";

const locationSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(200).optional(),
  areaType: z.string().max(100).optional(),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  archived: z.enum(["all", "true", "false"]).default("all"),
  reviewStatus: z.enum(["PENDING_REVIEW", "APPROVED", "CORRECTION_REQUIRED", "ARCHIVED"]).optional(),
  parentId: z.preprocess(
    (value) => {
      if (value === "root") return null;
      if (value === "" || value === "all" || value === null) return undefined;
      return value;
    },
    z.union([z.string().uuid(), z.null()]).optional(),
  ),
  sortBy: z
    .enum([
      "name",
      "slug",
      "areaType",
      "createdAt",
      "updatedAt",
      "isActive",
    ])
    .default("name"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
}).strict();

const createAreaSchema = z
  .object({
    name: z.string().min(1).max(200),
    slug: z.string().min(1).max(400),
    areaType: z.string().max(100).nullable().optional(),
    description: z.string().max(10_000).nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
    location: locationSchema.nullable().optional(),
  })
  .strict();

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = listQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) throw validationError("Invalid Area list query.");

    const result = await listDiscoveryAreas(prisma, actor, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      search: parsed.data.search,
      areaType: parsed.data.areaType,
      archived: parsed.data.archived === "all" ? undefined : parsed.data.archived === "true",
      reviewStatus: parsed.data.reviewStatus,
      isActive:
        parsed.data.status === "all"
          ? undefined
          : parsed.data.status === "active",
      parentId: parsed.data.parentId,
      sortBy: parsed.data.sortBy,
      sortOrder: parsed.data.sortOrder,
    });
    return noStoreJson(result);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = createAreaSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Area details.");

    const area = await createDiscoveryArea(prisma, actor, parsed.data);
    return noStoreJson({ area }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

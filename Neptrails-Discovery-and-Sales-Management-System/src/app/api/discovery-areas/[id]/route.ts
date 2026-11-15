import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  getDiscoveryArea,
  updateDiscoveryArea,
} from "@/server/discovery/discovery-areas";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const locationSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

const updateAreaSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    slug: z.string().min(1).max(400).optional(),
    areaType: z.string().max(100).nullable().optional(),
    description: z.string().max(10_000).nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
    location: locationSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const area = await getDiscoveryArea(
      prisma,
      actor,
      await parseAreaId(context),
    );
    return noStoreJson({ area });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const areaId = await parseAreaId(context);
    const parsed = updateAreaSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Area changes.");

    const area = await updateDiscoveryArea(
      prisma,
      actor,
      areaId,
      parsed.data,
    );
    return noStoreJson({ area });
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function parseAreaId(context: RouteContext): Promise<string> {
  const parsed = z.string().uuid().safeParse((await context.params).id);
  if (!parsed.success) throw validationError("Invalid Area identifier.");
  return parsed.data;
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

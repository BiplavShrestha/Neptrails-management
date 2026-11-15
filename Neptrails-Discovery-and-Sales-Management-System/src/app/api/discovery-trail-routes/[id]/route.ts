import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  getDiscoveryTrailRoute,
  updateDiscoveryTrailRoute,
} from "@/server/discovery-trail-routes/discovery-trail-route-management";

import {
  parseDiscoveryTrailRouteId,
  readJson,
  updateDiscoveryTrailRouteRequestSchema,
  validationError,
} from "../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTrailRouteId((await context.params).id);
    const type = await getDiscoveryTrailRoute(prisma, actor, typeId);
    return noStoreJson({ route: type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTrailRouteId((await context.params).id);
    const parsed = updateDiscoveryTrailRouteRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Trail Route changes.");
    }

    const type = await updateDiscoveryTrailRoute(
      prisma,
      actor,
      typeId,
      parsed.data,
    );
    return noStoreJson({ route: type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

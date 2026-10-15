import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { disableDiscoveryTrailRoute } from "@/server/discovery-trail-routes/discovery-trail-route-management";

import { parseDiscoveryTrailRouteId } from "../../request";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTrailRouteId((await context.params).id);
    const type = await disableDiscoveryTrailRoute(prisma, actor, typeId);
    return noStoreJson({ route: type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

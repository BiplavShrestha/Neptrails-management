import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { disableDiscoveryType } from "@/server/discovery-types/discovery-type-management";

import { parseDiscoveryTypeId } from "../../request";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTypeId((await context.params).id);
    const type = await disableDiscoveryType(prisma, actor, typeId);
    return noStoreJson({ type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

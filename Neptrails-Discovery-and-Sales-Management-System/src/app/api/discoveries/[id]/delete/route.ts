import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { softDeleteEntity } from "@/server/deletion/recoverable-deletion";

import { parseDiscoveryId } from "../../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseDiscoveryId((await context.params).id);
    return noStoreJson({
      deletion: await softDeleteEntity(prisma, actor, {
        entityType: "Discovery",
        entityId: discoveryId,
      }),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

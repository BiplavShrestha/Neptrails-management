import { prisma } from "@/lib/db/prisma";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { softDeleteEntity } from "@/server/deletion/recoverable-deletion";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; noteId: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const noteId = parseWorkflowIdentifier(params.noteId, "Discovery Note");
    return noStoreJson({
      deletion: await softDeleteEntity(prisma, actor, {
        entityType: "DiscoveryNote",
        entityId: noteId,
        discoveryId,
      }),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

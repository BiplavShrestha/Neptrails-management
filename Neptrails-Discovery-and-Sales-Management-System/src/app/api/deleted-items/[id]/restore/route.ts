import { prisma } from "@/lib/db/prisma";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { restoreDeletedItem } from "@/server/deletion/recoverable-deletion";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const deletionRecordId = parseWorkflowIdentifier(
      (await context.params).id,
      "Deleted Item",
    );
    return noStoreJson({
      restoration: await restoreDeletedItem(
        prisma,
        actor,
        deletionRecordId,
      ),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

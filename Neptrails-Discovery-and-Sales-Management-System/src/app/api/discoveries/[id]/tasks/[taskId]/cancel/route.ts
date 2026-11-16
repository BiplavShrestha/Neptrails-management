import { prisma } from "@/lib/db/prisma";
import { cancelDiscoveryTaskRequestSchema } from "@/app/api/discoveries/engagement-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { cancelDiscoveryTask } from "@/server/discoveries/discovery-tasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; taskId: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const taskId = parseWorkflowIdentifier(params.taskId, "Discovery Task");
    const body = await readJson(request);
    const parsed = cancelDiscoveryTaskRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationError("Invalid Task cancellation request.");
    return noStoreJson({
      task: await cancelDiscoveryTask(prisma, actor, discoveryId, taskId),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

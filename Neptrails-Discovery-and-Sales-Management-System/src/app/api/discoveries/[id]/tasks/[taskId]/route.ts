import { prisma } from "@/lib/db/prisma";
import { updateDiscoveryTaskRequestSchema } from "@/app/api/discoveries/engagement-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { updateDiscoveryTask } from "@/server/discoveries/discovery-tasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; taskId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const taskId = parseWorkflowIdentifier(params.taskId, "Discovery Task");
    const parsed = updateDiscoveryTaskRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Discovery Task changes.");
    return noStoreJson({
      task: await updateDiscoveryTask(prisma, actor, discoveryId, taskId, parsed.data),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

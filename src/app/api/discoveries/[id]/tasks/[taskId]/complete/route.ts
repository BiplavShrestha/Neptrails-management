import { prisma } from "@/lib/db/prisma";
import { completeDiscoveryTaskRequestSchema } from "@/app/api/discoveries/engagement-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { completeDiscoveryTask } from "@/server/discoveries/discovery-tasks";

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
    const parsed = completeDiscoveryTaskRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationError("Enter a valid completion note.");
    return noStoreJson({
      task: await completeDiscoveryTask(prisma, actor, discoveryId, taskId, parsed.data),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

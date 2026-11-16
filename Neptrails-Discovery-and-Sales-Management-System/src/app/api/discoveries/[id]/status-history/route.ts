import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { listDiscoveryStatusHistory } from "@/server/discoveries/discovery-status-workflow";

import { parseWorkflowIdentifier } from "../../workflow-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier(
      (await context.params).id,
      "Discovery",
    );
    return noStoreJson({
      history: await listDiscoveryStatusHistory(prisma, actor, discoveryId),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { changeDiscoveryStatus } from "@/server/discoveries/discovery-status-workflow";

import { readJson, validationError } from "../../request";
import {
  changeDiscoveryStatusRequestSchema,
  parseWorkflowIdentifier,
} from "../../workflow-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier(
      (await context.params).id,
      "Discovery",
    );
    const parsed = changeDiscoveryStatusRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter a valid status change.");
    }
    const result = await changeDiscoveryStatus(prisma, actor, discoveryId, {
      targetStatus: parsed.data.status,
      reason: parsed.data.reason,
      previousHistoryId: parsed.data.previousHistoryId,
    });
    return noStoreJson(result);
  } catch (error) {
    return authErrorResponse(error);
  }
}

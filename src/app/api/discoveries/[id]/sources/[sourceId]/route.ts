import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { updateDiscoverySource } from "@/server/discoveries/discovery-sources";

import { readJson, validationError } from "../../../request";
import {
  parseWorkflowIdentifier,
  updateDiscoverySourceRequestSchema,
} from "../../../workflow-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string; sourceId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const sourceId = parseWorkflowIdentifier(
      params.sourceId,
      "Discovery Source",
    );
    const parsed = updateDiscoverySourceRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Discovery Source changes.");
    }
    const source = await updateDiscoverySource(
      prisma,
      actor,
      discoveryId,
      sourceId,
      parsed.data,
    );
    return noStoreJson({ source });
  } catch (error) {
    return authErrorResponse(error);
  }
}

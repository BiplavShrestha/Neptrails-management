import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoverySource,
  listDiscoverySources,
} from "@/server/discoveries/discovery-sources";

import { readJson, validationError } from "../../request";
import {
  createDiscoverySourceRequestSchema,
  parseWorkflowIdentifier,
} from "../../workflow-request";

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
      sources: await listDiscoverySources(prisma, actor, discoveryId),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier(
      (await context.params).id,
      "Discovery",
    );
    const parsed = createDiscoverySourceRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Discovery Source details.");
    }
    const source = await createDiscoverySource(
      prisma,
      actor,
      discoveryId,
      parsed.data,
    );
    return noStoreJson({ source }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

import { prisma } from "@/lib/db/prisma";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { approveDiscoveryClaimRequestSchema } from "@/app/api/discoveries/review-request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { approveDiscoveryClaim } from "@/server/discoveries/discovery-claims";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; claimId: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const claimId = parseWorkflowIdentifier(params.claimId, "Discovery Claim");
    const parsed = approveDiscoveryClaimRequestSchema.safeParse(
      (await readJson(request)) ?? {},
    );
    if (!parsed.success) throw validationError("Enter valid Claim approval details.");
    return noStoreJson(
      await approveDiscoveryClaim(prisma, actor, discoveryId, claimId, parsed.data),
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}

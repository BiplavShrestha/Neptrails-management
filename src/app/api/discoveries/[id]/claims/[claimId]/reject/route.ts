import { prisma } from "@/lib/db/prisma";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { rejectDiscoveryClaimRequestSchema } from "@/app/api/discoveries/review-request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { rejectDiscoveryClaim } from "@/server/discoveries/discovery-claims";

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
    const body = await readJson(request);
    if (
      typeof body !== "object" ||
      body === null ||
      !("rejectionReason" in body) ||
      typeof body.rejectionReason !== "string" ||
      !body.rejectionReason.trim()
    ) {
      throw new AuthError(
        "CLAIM_REJECTION_REASON_REQUIRED",
        "Rejection Reason is required.",
        400,
      );
    }
    const parsed = rejectDiscoveryClaimRequestSchema.safeParse(body);
    if (!parsed.success) throw validationError("Enter a rejection reason.");
    return noStoreJson({
      claim: await rejectDiscoveryClaim(
        prisma,
        actor,
        discoveryId,
        claimId,
        parsed.data,
      ),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

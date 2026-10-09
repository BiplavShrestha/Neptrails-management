import { prisma } from "@/lib/db/prisma";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { updateDiscoveryVerificationRequestSchema } from "@/app/api/discoveries/review-request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { updateDiscoveryVerification } from "@/server/discoveries/discovery-verifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string; verificationId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const verificationId = parseWorkflowIdentifier(
      params.verificationId,
      "Discovery Verification",
    );
    const parsed = updateDiscoveryVerificationRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) throw validationError("Enter valid Verification changes.");
    return noStoreJson({
      verification: await updateDiscoveryVerification(
        prisma,
        actor,
        discoveryId,
        verificationId,
        parsed.data,
      ),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

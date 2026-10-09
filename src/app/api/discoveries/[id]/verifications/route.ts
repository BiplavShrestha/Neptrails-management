import { prisma } from "@/lib/db/prisma";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { createDiscoveryVerificationRequestSchema } from "@/app/api/discoveries/review-request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoveryVerification,
  listDiscoveryVerifications,
} from "@/server/discoveries/discovery-verifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier((await context.params).id, "Discovery");
    return noStoreJson({
      verifications: await listDiscoveryVerifications(prisma, actor, discoveryId),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier((await context.params).id, "Discovery");
    const parsed = createDiscoveryVerificationRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) throw validationError("Enter valid Verification details.");
    return noStoreJson({
      verification: await createDiscoveryVerification(
        prisma,
        actor,
        discoveryId,
        parsed.data,
      ),
    }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

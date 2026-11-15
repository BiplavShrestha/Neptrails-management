import { prisma } from "@/lib/db/prisma";
import { updateContactLogRequestSchema } from "@/app/api/discoveries/engagement-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { updateContactLog } from "@/server/discoveries/contact-logs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; contactId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const contactId = parseWorkflowIdentifier(params.contactId, "Contact Log");
    const parsed = updateContactLogRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Contact Log changes.");
    return noStoreJson({
      contact: await updateContactLog(
        prisma,
        actor,
        discoveryId,
        contactId,
        parsed.data,
      ),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

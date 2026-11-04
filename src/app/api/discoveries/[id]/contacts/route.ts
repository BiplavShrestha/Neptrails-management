import { prisma } from "@/lib/db/prisma";
import {
  createContactLogRequestSchema,
} from "@/app/api/discoveries/engagement-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createContactLog,
  listContactLogs,
} from "@/server/discoveries/contact-logs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier((await context.params).id, "Discovery");
    return noStoreJson({ contacts: await listContactLogs(prisma, actor, discoveryId) });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier((await context.params).id, "Discovery");
    const parsed = createContactLogRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Contact Log details.");
    const result = await createContactLog(prisma, actor, discoveryId, {
      contactedAt: parsed.data.contactedAt,
      contactMode: parsed.data.contactMode,
      contactNumber: parsed.data.contactNumber,
      attemptState: parsed.data.attemptState,
      outcome: parsed.data.outcome,
      purpose: parsed.data.purpose,
      details: parsed.data.details,
      ...(parsed.data.status
        ? {
            statusTransition: {
              status: parsed.data.status,
              reason: parsed.data.reason,
            },
          }
        : {}),
    });
    return noStoreJson(result, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

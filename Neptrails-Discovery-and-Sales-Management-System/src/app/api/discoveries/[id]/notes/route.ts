import { prisma } from "@/lib/db/prisma";
import { createDiscoveryNoteRequestSchema } from "@/app/api/discoveries/note-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoveryNote,
  listDiscoveryNotes,
} from "@/server/discoveries/discovery-notes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseWorkflowIdentifier((await context.params).id, "Discovery");
    return noStoreJson({
      notes: await listDiscoveryNotes(prisma, actor, discoveryId),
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
    const parsed = createDiscoveryNoteRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Internal Note details.");
    return noStoreJson({
      note: await createDiscoveryNote(prisma, actor, discoveryId, parsed.data),
    }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

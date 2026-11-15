import { prisma } from "@/lib/db/prisma";
import { updateDiscoveryNoteRequestSchema } from "@/app/api/discoveries/note-request";
import { readJson, validationError } from "@/app/api/discoveries/request";
import { parseWorkflowIdentifier } from "@/app/api/discoveries/workflow-request";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { updateDiscoveryNote } from "@/server/discoveries/discovery-notes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; noteId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseWorkflowIdentifier(params.id, "Discovery");
    const noteId = parseWorkflowIdentifier(params.noteId, "Discovery Note");
    const parsed = updateDiscoveryNoteRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Enter valid Internal Note changes.");
    return noStoreJson({
      note: await updateDiscoveryNote(
        prisma,
        actor,
        discoveryId,
        noteId,
        parsed.data,
      ),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

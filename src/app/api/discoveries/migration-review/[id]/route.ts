import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { requireSameOrigin } from "@/server/auth/origin";
import { decideWorkflowMigration, getWorkflowMigration } from "@/server/discoveries/workflow-migration";
import { readJson } from "../../request";
import { parseWorkflowIdentifier } from "../../workflow-request";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseWorkflowIdentifier((await context.params).id, "Discovery");
    return noStoreJson(await getWorkflowMigration(prisma, actor, id));
  } catch (error) { return authErrorResponse(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseWorkflowIdentifier((await context.params).id, "Discovery");
    return noStoreJson(await decideWorkflowMigration(prisma, actor, id, await readJson(request)));
  } catch (error) { return authErrorResponse(error); }
}

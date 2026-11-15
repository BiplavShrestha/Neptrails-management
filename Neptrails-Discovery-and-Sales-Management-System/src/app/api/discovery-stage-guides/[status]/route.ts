import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { requireSameOrigin } from "@/server/auth/origin";
import { changeStageGuide, getStageGuide } from "@/server/discoveries/discovery-stage-guides";
import { readStageGuideBody } from "../request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ status: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    return noStoreJson(await getStageGuide(prisma, actor, (await context.params).status));
  } catch (error) { return authErrorResponse(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    return noStoreJson(await changeStageGuide(prisma, actor, (await context.params).status, await readStageGuideBody(request)));
  } catch (error) { return authErrorResponse(error); }
}

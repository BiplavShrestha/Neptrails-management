import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { assignManualArea, getDiscoveryAreaAssignment } from "@/server/discovery/area-assignment-management";
import { AuthError } from "@/server/auth/errors";
import { parseDiscoveryId } from "../../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const assignmentSchema = z.object({ areaId: z.string().uuid().nullable(), reason: z.string().max(2_000).nullable().optional() }).strict();

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseDiscoveryId((await context.params).id);
    return noStoreJson(await getDiscoveryAreaAssignment(prisma, actor, discoveryId));
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseDiscoveryId((await context.params).id);
    const parsed = assignmentSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter a valid Area assignment.", 400);
    return noStoreJson(await assignManualArea(prisma, actor, discoveryId, parsed.data));
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { return null; }
}

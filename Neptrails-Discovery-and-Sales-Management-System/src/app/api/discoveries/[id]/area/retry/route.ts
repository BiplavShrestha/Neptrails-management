import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { retryAreaDetection } from "@/server/discovery/area-assignment-management";
import { AuthError } from "@/server/auth/errors";
import { parseDiscoveryId } from "../../../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ forceRefresh: z.boolean().optional() }).strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseDiscoveryId((await context.params).id);
    const body = await readJson(request);
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter valid retry options.", 400);
    return noStoreJson(await retryAreaDetection(prisma, actor, discoveryId, parsed.data));
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { return null; }
}

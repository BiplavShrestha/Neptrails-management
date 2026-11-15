import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { AuthError } from "@/server/auth/errors";
import { reviewAreaSuggestion } from "@/server/discovery/area-assignment-management";
import { parseDiscoveryId } from "../../../../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; suggestionId: string }> };
const schema = z.object({ action: z.enum(["approve", "reject"]), reason: z.string().max(2_000).nullable().optional() }).strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = await context.params;
    const discoveryId = parseDiscoveryId(params.id);
    const suggestionId = z.string().uuid().safeParse(params.suggestionId);
    if (!suggestionId.success) throw new AuthError("VALIDATION_ERROR", "Invalid Area suggestion identifier.", 400);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter a valid suggestion review action.", 400);
    return noStoreJson(await reviewAreaSuggestion(prisma, actor, discoveryId, suggestionId.data, parsed.data));
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { return null; }
}

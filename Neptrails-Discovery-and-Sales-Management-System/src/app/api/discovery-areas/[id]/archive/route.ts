import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { AuthError } from "@/server/auth/errors";
import { archiveDiscoveryArea } from "@/server/discovery/area-catalog-management";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ reason: z.string().min(1).max(2_000) }).strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = z.string().uuid().safeParse((await context.params).id);
    if (!id.success) throw new AuthError("VALIDATION_ERROR", "Invalid Area identifier.", 400);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Provide an archive reason.", 400);
    return noStoreJson(await archiveDiscoveryArea(prisma, actor, id.data, parsed.data.reason));
  } catch (error) { return authErrorResponse(error); }
}

async function readJson(request: Request): Promise<unknown> { try { return await request.json(); } catch { return null; } }

import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { markAreaNotificationRead } from "@/server/discovery/area-notifications";
import { AuthError } from "@/server/auth/errors";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = z.string().uuid().safeParse((await context.params).id);
    if (!id.success) throw new AuthError("VALIDATION_ERROR", "Invalid notification identifier.", 400);
    return noStoreJson({ notification: await markAreaNotificationRead(prisma, actor, id.data) });
  } catch (error) { return authErrorResponse(error); }
}

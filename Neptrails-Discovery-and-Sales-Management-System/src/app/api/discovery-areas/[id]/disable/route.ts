import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { disableDiscoveryArea } from "@/server/discovery/discovery-areas";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const areaId = parseAreaId((await context.params).id);
    const area = await disableDiscoveryArea(prisma, actor, areaId);
    return noStoreJson({ area });
  } catch (error) {
    return authErrorResponse(error);
  }
}

function parseAreaId(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) {
    throw new AuthError("VALIDATION_ERROR", "Invalid Area identifier.", 400);
  }
  return parsed.data;
}

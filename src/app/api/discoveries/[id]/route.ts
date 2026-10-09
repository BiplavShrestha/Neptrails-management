import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  getDiscovery,
  updateDiscovery,
} from "@/server/discoveries/discovery-management";

import {
  parseDiscoveryId,
  readJson,
  updateDiscoveryRequestSchema,
  validationError,
} from "../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseDiscoveryId((await context.params).id);
    return noStoreJson({ discovery: await getDiscovery(prisma, actor, id) });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseDiscoveryId((await context.params).id);
    const parsed = updateDiscoveryRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw validationError("Enter valid Discovery changes.");
    }
    return noStoreJson({
      discovery: await updateDiscovery(prisma, actor, id, parsed.data),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

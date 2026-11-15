import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  getDiscoveryType,
  updateDiscoveryType,
} from "@/server/discovery-types/discovery-type-management";

import {
  parseDiscoveryTypeId,
  readJson,
  updateDiscoveryTypeRequestSchema,
  validationError,
} from "../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTypeId((await context.params).id);
    const type = await getDiscoveryType(prisma, actor, typeId);
    return noStoreJson({ type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const typeId = parseDiscoveryTypeId((await context.params).id);
    const parsed = updateDiscoveryTypeRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Discovery Type changes.");
    }

    const type = await updateDiscoveryType(
      prisma,
      actor,
      typeId,
      parsed.data,
    );
    return noStoreJson({ type });
  } catch (error) {
    return authErrorResponse(error);
  }
}

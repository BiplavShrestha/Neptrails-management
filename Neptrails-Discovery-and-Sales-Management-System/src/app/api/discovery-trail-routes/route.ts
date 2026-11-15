import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoveryTrailRoute,
  listDiscoveryTrailRoutes,
} from "@/server/discovery-trail-routes/discovery-trail-route-management";

import {
  createDiscoveryTrailRouteRequestSchema,
  discoveryTrailRouteListQuerySchema,
  readJson,
  validationError,
} from "./request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = discoveryTrailRouteListQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) {
      throw validationError("Invalid Trail Route list query.");
    }

    const result = await listDiscoveryTrailRoutes(prisma, actor, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      search: parsed.data.search,
      isActive:
        parsed.data.status === "all"
          ? undefined
          : parsed.data.status === "active",
      sortBy: parsed.data.sortBy,
      sortOrder: parsed.data.sortOrder,
    });
    return noStoreJson(result);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = createDiscoveryTrailRouteRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Trail Route details.");
    }

    const type = await createDiscoveryTrailRoute(prisma, actor, parsed.data);
    return noStoreJson({ route: type }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

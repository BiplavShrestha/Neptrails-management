import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscoveryType,
  listDiscoveryTypes,
} from "@/server/discovery-types/discovery-type-management";

import {
  createDiscoveryTypeRequestSchema,
  discoveryTypeListQuerySchema,
  readJson,
  validationError,
} from "./request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = discoveryTypeListQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) {
      throw validationError("Invalid Discovery Type list query.");
    }

    const result = await listDiscoveryTypes(prisma, actor, {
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
    const parsed = createDiscoveryTypeRequestSchema.safeParse(
      await readJson(request),
    );
    if (!parsed.success) {
      throw validationError("Enter valid Discovery Type details.");
    }

    const type = await createDiscoveryType(prisma, actor, parsed.data);
    return noStoreJson({ type }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import {
  createDiscovery,
  listDiscoveries,
} from "@/server/discoveries/discovery-management";

import {
  createDiscoveryRequestSchema,
  discoveryListQuerySchema,
  readJson,
  validationError,
} from "./request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = discoveryListQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) throw validationError("Invalid Discovery list query.");
    return noStoreJson(await listDiscoveries(prisma, actor, parsed.data));
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = createDiscoveryRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw validationError("Enter valid Discovery details.");
    }
    const discovery = await createDiscovery(prisma, actor, parsed.data);
    return noStoreJson({ discovery }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

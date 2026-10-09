import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getDiscoveryAreaTree } from "@/server/discovery/discovery-areas";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const areas = await getDiscoveryAreaTree(prisma, actor);
    return noStoreJson({ areas });
  } catch (error) {
    return authErrorResponse(error);
  }
}

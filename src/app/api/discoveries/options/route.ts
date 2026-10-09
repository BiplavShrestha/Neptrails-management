import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getDiscoveryAssignmentOptions } from "@/server/discoveries/discovery-management";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    return noStoreJson(await getDiscoveryAssignmentOptions(prisma, actor));
  } catch (error) {
    return authErrorResponse(error);
  }
}

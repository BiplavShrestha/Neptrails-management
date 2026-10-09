import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { listAssignableRoles } from "@/server/users/user-management";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const roles = await listAssignableRoles(prisma, actor);
    return noStoreJson({ roles });
  } catch (error) {
    return authErrorResponse(error);
  }
}

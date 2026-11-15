import { prisma } from "@/lib/db/prisma";
import { getDashboardData } from "@/server/analytics/dashboard";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    return noStoreJson({ dashboard: await getDashboardData(prisma, actor) });
  } catch (error) {
    return authErrorResponse(error);
  }
}

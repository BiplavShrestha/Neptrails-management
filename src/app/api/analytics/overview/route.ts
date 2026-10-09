import { prisma } from "@/lib/db/prisma";
import { resolveAnalyticsDateRange } from "@/server/analytics/date-range";
import { getOperationalAnalytics } from "@/server/analytics/operational-analytics";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const range = resolveAnalyticsDateRange(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    return noStoreJson({
      analytics: await getOperationalAnalytics(prisma, actor, range),
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}

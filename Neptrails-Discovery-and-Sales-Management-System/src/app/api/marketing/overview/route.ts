import { prisma } from "@/lib/db/prisma";
import { resolveAnalyticsDateRange } from "@/server/analytics/date-range";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getMarketingOverview } from "@/server/marketing/marketing-overview";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const now = new Date();
    const range = resolveAnalyticsDateRange(Object.fromEntries(new URL(request.url).searchParams.entries()), now);
    return noStoreJson({ marketing: await getMarketingOverview(prisma, actor, range, now) });
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return noStoreJson({ error: { code: "MARKETING_UNAVAILABLE", message: "Marketing data is temporarily unavailable. Please try again." } }, 503);
  }
}

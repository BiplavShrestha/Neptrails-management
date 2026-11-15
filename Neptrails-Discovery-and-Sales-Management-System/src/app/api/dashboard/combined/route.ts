import { prisma } from "@/lib/db/prisma";
import { getCombinedDashboardSection, type DashboardSection } from "@/server/analytics/combined-dashboard";
import { resolveDashboardPeriod } from "@/server/analytics/dashboard-period";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { AuthError } from "@/server/auth/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SECTIONS = ["overview", "phase", "contact", "tasks", "staff", "migration"] as const;

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const section = query.section;
    if (!SECTIONS.some((item) => item === section)) throw new AuthError("VALIDATION_ERROR", "Invalid dashboard section.", 400);
    delete query.section;
    const period = resolveDashboardPeriod(query);
    return noStoreJson({ section, data: await getCombinedDashboardSection(prisma, actor, section as DashboardSection, period) });
  } catch (error) {
    return authErrorResponse(error);
  }
}

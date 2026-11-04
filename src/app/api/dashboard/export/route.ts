import { prisma } from "@/lib/db/prisma";
import { dashboardCsv, dashboardPdf, loadDashboardExportRows } from "@/server/analytics/dashboard-export";
import { resolveDashboardPeriod } from "@/server/analytics/dashboard-period";
import { authErrorResponse } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const format = query.format;
    if (format !== "csv" && format !== "pdf") throw new AuthError("VALIDATION_ERROR", "Choose CSV or PDF.", 400);
    delete query.format;
    const period = resolveDashboardPeriod(query);
    const rows = await loadDashboardExportRows(prisma, actor, period);
    let body: string | ArrayBuffer;
    if (format === "csv") body = dashboardCsv(rows);
    else {
      const pdf = dashboardPdf(rows, period);
      body = new ArrayBuffer(pdf.byteLength);
      new Uint8Array(body).set(pdf);
    }
    return new Response(body, { headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
      "Content-Disposition": `attachment; filename="dashboard-summary.${format}"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return authErrorResponse(error);
  }
}
